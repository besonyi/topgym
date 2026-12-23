import type { NewProgramInput, ProgramUpdate, ProgramView, SkipInput, TargetState } from '@topgym/shared';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import { plannedBlocks, plannedWorkouts, programs, targets } from '../db/schema';
import { AppError } from '../http/errors';
import { planContents, removeLeftOver, writeContents } from './contents';

type ProgramRow = typeof programs.$inferSelect;

// Reading

/** One row per block. A single statement, so that a program and its contents always match. */
export const blockRows = (db: Db | Tx, where: SQL | undefined) =>
  db
    .select({ program: programs, planned: plannedWorkouts, block: plannedBlocks, target: targets })
    .from(programs)
    .innerJoin(plannedWorkouts, eq(plannedWorkouts.programId, programs.id))
    .innerJoin(plannedBlocks, eq(plannedBlocks.plannedWorkoutId, plannedWorkouts.id))
    .innerJoin(targets, eq(targets.id, plannedBlocks.targetId))
    .where(where)
    .orderBy(programs.name, programs.id, plannedWorkouts.position, plannedBlocks.position);
type BlockRow = Awaited<ReturnType<typeof blockRows>>[number];

function toViews(rows: BlockRow[]): ProgramView[] {
  const views: ProgramView[] = [];
  for (const { program, planned, block, target } of rows) {
    if (views.at(-1)?.id !== program.id) {
      const { personId: _personId, ...shown } = program;
      views.push({ ...shown, plannedWorkouts: [] });
    }
    const { plannedWorkouts: days } = views.at(-1)!;
    if (days.at(-1)?.id !== planned.id) days.push({ id: planned.id, name: planned.name, blocks: [] });
    const { id: targetId, programId: _programId, ...state } = target;
    days.at(-1)!.blocks.push({ id: block.id, restSeconds: block.restSeconds, targetId, ...state });
  }
  return views;
}

const owned = (personId: string, id: string) => and(eq(programs.id, id), eq(programs.personId, personId));

export async function listPrograms(db: Db, personId: string): Promise<ProgramView[]> {
  return toViews(await blockRows(db, eq(programs.personId, personId)));
}

export async function getProgram(db: Db | Tx, personId: string, id: string): Promise<ProgramView> {
  const [view] = toViews(await blockRows(db, owned(personId, id)));
  if (!view) throw new AppError(404, 'not_found');
  return view;
}

// Changing

/** Locks a person's own program until the transaction ends; 404 if it is not theirs. */
export async function lockProgram(tx: Tx, personId: string, id: string): Promise<ProgramRow> {
  const [program] = await tx.select().from(programs).where(owned(personId, id)).for('update');
  if (!program) throw new AppError(404, 'not_found');
  return program;
}

/** One change to a person's own program: a transaction that holds the program's row. */
function change(
  db: Db,
  personId: string,
  id: string,
  apply: (tx: Tx, program: ProgramRow) => Promise<void>,
): Promise<ProgramView> {
  return db.transaction(async (tx) => {
    await apply(tx, await lockProgram(tx, personId, id));
    return getProgram(tx, personId, id);
  });
}

async function setProgram(tx: Tx, id: string, values: Partial<typeof programs.$inferInsert>): Promise<void> {
  await tx
    .update(programs)
    .set({ ...values, version: sql`${programs.version} + 1` })
    .where(eq(programs.id, id));
}

/**
 * For a change to a program's contents made elsewhere, so that an editor opened before cannot undo
 * it. The caller must already hold the program's lock and have checked whose it is.
 */
export async function raiseVersion(tx: Tx, programId: string): Promise<void> {
  await setProgram(tx, programId, {});
}

/** Asked again with the same id, it answers with the program as it is; 404 if that is someone else's. */
export function createProgram(db: Db, personId: string, input: NewProgramInput): Promise<ProgramView> {
  return db.transaction(async (tx) => {
    const { id, name, weeks } = input;
    // Waits for a request with this id that is still being answered.
    const created = await tx
      .insert(programs)
      .values({ id, personId, name, weeks })
      .onConflictDoNothing({ target: programs.id })
      .returning({ id: programs.id });
    if (created.length > 0) await writeContents(tx, await planContents(tx, id, input, []));
    return getProgram(tx, personId, id);
  });
}

export function updateProgram(db: Db, personId: string, id: string, input: ProgramUpdate): Promise<ProgramView> {
  return change(db, personId, id, async (tx, program) => {
    if (input.version !== program.version) throw new AppError(409, 'program_changed');
    const before = await blockRows(tx, eq(programs.id, id));
    const contents = await planContents(tx, id, input, before);
    await writeContents(tx, contents);

    const { name, weeks } = input;
    const order = (rows: Array<{ id: string }>) => [...new Set(rows.map((row) => row.id))];
    const standing = standingAfterEdit(program, weeks, order(before.map((row) => row.planned)), order(contents.days));
    await setProgram(tx, id, { name, weeks, ...standing });
    // Only now, when the program no longer points at a planned workout that goes.
    await removeLeftOver(tx, before, contents);
  });
}

export async function deleteProgram(db: Db, personId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockProgram(tx, personId, id);
    // The blocks first: they refer to the targets, which go with the program.
    const days = tx.select({ id: plannedWorkouts.id }).from(plannedWorkouts).where(eq(plannedWorkouts.programId, id));
    await tx.delete(plannedBlocks).where(inArray(plannedBlocks.plannedWorkoutId, days));
    await tx.delete(programs).where(eq(programs.id, id));
  });
}

// Position

type Standing = Pick<ProgramRow, 'status' | 'week' | 'nextPlannedWorkoutId'>;

const finishedIn = (week: number): Standing => ({ status: 'finished', week, nextPlannedWorkoutId: null });

function startOfNextWeek({ status, week }: Standing, weeks: number, first: string): Standing {
  return week < weeks ? { status, week: week + 1, nextPlannedWorkoutId: first } : finishedIn(week);
}

/** Where a program stands after its weeks and the order of its planned workouts were changed. */
function standingAfterEdit(program: ProgramRow, weeks: number, before: string[], after: string[]): Standing {
  const { status, week, nextPlannedWorkoutId: next } = program;
  if (week > weeks) return finishedIn(weeks);
  if (next === null || after.includes(next)) return { status, week, nextPlannedWorkoutId: next };

  // The next one was deleted. What follows those already done this week took its place; failing
  // that, one that was still to come and has been moved forward.
  const done = new Set(before.slice(0, before.indexOf(next)));
  const toCome = new Set(before.slice(before.indexOf(next)));
  const lastDone = Math.max(-1, ...after.map((id, index) => (done.has(id) ? index : -1)));
  const inItsPlace = after[lastDone + 1] ?? after.find((id) => toCome.has(id));
  return inItsPlace ? { status, week, nextPlannedWorkoutId: inItsPlace } : startOfNextWeek(program, weeks, after[0]);
}

/** The ids of a program's planned workouts, in order. */
async function plannedWorkoutIds(tx: Tx, programId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: plannedWorkouts.id })
    .from(plannedWorkouts)
    .where(eq(plannedWorkouts.programId, programId))
    .orderBy(plannedWorkouts.position);
  return rows.map((row) => row.id);
}

/**
 * Moves a program past its next planned workout, active or not; one without a next stays as it
 * is. The caller must already hold the program's lock and have checked whose it is: `lockProgram`
 * does both.
 */
export async function advanceProgram(tx: Tx, programId: string): Promise<void> {
  const [program] = await tx.select().from(programs).where(eq(programs.id, programId));
  const { status, week, weeks, nextPlannedWorkoutId: next } = program;
  if (next === null) return;
  const ids = await plannedWorkoutIds(tx, programId);
  const following = ids[ids.indexOf(next) + 1];
  await setProgram(
    tx,
    programId,
    following ? { status, week, nextPlannedWorkoutId: following } : startOfNextWeek(program, weeks, ids[0]),
  );
}

export function activateProgram(db: Db, personId: string, id: string): Promise<ProgramView> {
  return change(db, personId, id, async (tx, { status, nextPlannedWorkoutId: next }) => {
    if (status === 'finished') throw new AppError(409, 'program_finished');
    if (status === 'active') return;
    await setProgram(tx, id, {
      status: 'active',
      nextPlannedWorkoutId: next ?? (await plannedWorkoutIds(tx, id))[0],
    });
  });
}

/** Keeps the position. A program that is not active stays as it is. */
export function deactivateProgram(db: Db, personId: string, id: string): Promise<ProgramView> {
  return change(db, personId, id, async (tx, { status }) => {
    if (status === 'active') await setProgram(tx, id, { status: 'inactive' });
  });
}

/** Skips the planned workout the person saw as next, unless the program has moved on since. */
export function skipPlannedWorkout(
  db: Db,
  personId: string,
  id: string,
  shown: SkipInput,
): Promise<ProgramView> {
  return change(db, personId, id, async (tx, { status, week, nextPlannedWorkoutId: next }) => {
    if (status !== 'active') throw new AppError(409, 'program_not_active');
    if (shown.plannedWorkoutId !== next || shown.week !== week) throw new AppError(409, 'program_changed');
    await advanceProgram(tx, id);
  });
}

export function restartProgram(db: Db, personId: string, id: string): Promise<ProgramView> {
  return change(db, personId, id, async (tx) => {
    const [first] = await plannedWorkoutIds(tx, id);
    await setProgram(tx, id, { status: 'active', week: 1, nextPlannedWorkoutId: first });
  });
}

/**
 * Stores what the rules made of a target, whatever its size, and raises its program's version, so
 * that an editor opened before cannot undo it. The caller must already hold the program's lock and
 * have checked whose it is: `lockProgram` does both.
 */
export async function writeTargetState(tx: Tx, targetId: string, state: TargetState): Promise<void> {
  const { rule, stepG, values, missCount } = state;
  const [written] = await tx
    .update(targets)
    .set({ rule, stepG, values, missCount })
    .where(eq(targets.id, targetId))
    .returning({ programId: targets.programId });
  if (!written) throw new Error(`There is no target ${targetId}`);
  await raiseVersion(tx, written.programId);
}
