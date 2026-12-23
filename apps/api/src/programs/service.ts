import { randomUUID } from 'node:crypto';
import {
  TARGET_LIMITS,
  type PlannedBlockInput,
  type ProgramInput,
  type ProgramUpdate,
  type ProgramView,
  type TargetNumber,
  type TargetState,
  type TargetValues,
} from '@topgym/shared';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import { exercises, plannedBlocks, plannedWorkouts, programs, targets } from '../db/schema';
import { AppError } from '../http/errors';

type ProgramRow = typeof programs.$inferSelect;
type TargetRow = typeof targets.$inferSelect;
type Exercise = Pick<typeof exercises.$inferSelect, 'id' | 'measure' | 'takesAddedWeight'>;

const invalid = () => new AppError(400, 'validation');

// Reading

/** One row per block. A single statement, so that a program and its contents always match. */
const blockRows = (db: Db | Tx, where: SQL | undefined) =>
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
    const { exerciseId, rule, stepG, values, missCount } = target;
    days.at(-1)!.blocks.push({ id: block.id, exerciseId, restSeconds: block.restSeconds, rule, stepG, values, missCount });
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

async function lockProgram(tx: Tx, where: SQL | undefined): Promise<ProgramRow> {
  const [program] = await tx.select().from(programs).where(where).for('update');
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
    await apply(tx, await lockProgram(tx, owned(personId, id)));
    return getProgram(tx, personId, id);
  });
}

async function setProgram(tx: Tx, id: string, values: Partial<typeof programs.$inferInsert>): Promise<void> {
  await tx
    .update(programs)
    .set({ ...values, version: sql`${programs.version} + 1` })
    .where(eq(programs.id, id));
}

export function createProgram(db: Db, personId: string, input: ProgramInput): Promise<ProgramView> {
  return db.transaction(async (tx) => {
    const { name, weeks } = input;
    const [{ id }] = await tx.insert(programs).values({ personId, name, weeks }).returning({ id: programs.id });
    await writeContents(tx, await planContents(tx, id, input, []));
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
    await lockProgram(tx, owned(personId, id));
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
 * is. For use in the transaction that finishes a workout.
 */
export async function advanceProgram(tx: Tx, programId: string): Promise<void> {
  const program = await lockProgram(tx, eq(programs.id, programId));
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

export function skipPlannedWorkout(db: Db, personId: string, id: string): Promise<ProgramView> {
  return change(db, personId, id, async (tx, { status }) => {
    if (status !== 'active') throw new AppError(409, 'program_not_active');
    await advanceProgram(tx, id);
  });
}

export function restartProgram(db: Db, personId: string, id: string): Promise<ProgramView> {
  return change(db, personId, id, async (tx) => {
    const [first] = await plannedWorkoutIds(tx, id);
    await setProgram(tx, id, { status: 'active', week: 1, nextPlannedWorkoutId: first });
  });
}

// Targets

/**
 * Stores what the rules made of a target, whatever its size, and raises its program's version, so
 * that an editor opened before cannot undo it. For use in the transaction that finishes a workout.
 */
export async function writeTargetState(tx: Tx, targetId: string, state: TargetState): Promise<void> {
  const [target] = await tx.select({ programId: targets.programId }).from(targets).where(eq(targets.id, targetId));
  if (!target) throw new Error(`There is no target ${targetId}`);
  // The program first, in the order in which every other change takes its locks.
  await setProgram(tx, target.programId, {});
  const { rule, stepG, values, missCount } = state;
  await tx.update(targets).set({ rule, stepG, values, missCount }).where(eq(targets.id, targetId));
}

/** What blocks must have in common to share a target. */
function schemeOf({ exerciseId, rule, values }: Pick<PlannedBlockInput, 'exerciseId' | 'rule' | 'values'>): string {
  const amount = values.kind === 'hold' ? [values.seconds] : [values.repsLow, values.repsHigh];
  return JSON.stringify([exerciseId, rule, values.kind, values.sets, ...amount]);
}

type PlacedBlock = PlannedBlockInput & { id: string };

/**
 * The targets of a program's blocks, given in program order: one per scheme, with the weight of
 * its first block. `before` holds the target each block had.
 */
function assignTargets(programId: string, blocks: PlacedBlock[], before: Map<string, TargetRow>) {
  const groups = new Map<string, PlacedBlock[]>();
  for (const block of blocks) {
    const scheme = schemeOf(block);
    groups.set(scheme, [...(groups.get(scheme) ?? []), block]);
  }
  // A target never changes its exercise: its past results are of that one.
  const earlier = ([first, ...rest]: PlacedBlock[]) =>
    [first, ...rest].flatMap(({ id }) => before.get(id) ?? []).filter((row) => row.exerciseId === first.exerciseId);

  // Which scheme keeps a target. Where its blocks no longer agree, those left as they were do.
  const keeper = new Map<string, string>();
  for (const [scheme, group] of groups) {
    for (const row of earlier(group)) if (schemeOf(row) === scheme) keeper.set(row.id, scheme);
  }
  return [...groups].map(([scheme, group]) => {
    const [{ exerciseId, rule, stepG, values }] = group;
    if (group.some((block) => block.stepG !== stepG)) throw invalid();
    const kept = earlier(group).find((row) => (keeper.get(row.id) ?? scheme) === scheme);
    if (kept) keeper.set(kept.id, scheme);
    const unchanged = kept && schemeOf(kept) === scheme && kept.values.weightG === values.weightG;
    const row: TargetRow = {
      id: kept?.id ?? randomUUID(),
      programId,
      exerciseId,
      rule,
      stepG,
      values,
      missCount: unchanged ? kept.missCount : 0,
    };
    return { row, blockIds: group.map((block) => block.id) };
  });
}

// Contents

/** A number past its limit is allowed only where the rules had already taken a target to it. */
function withinLimits(values: TargetValues, known: TargetValues[]): boolean {
  const { kind: _kind, ...numbers } = values;
  return (Object.entries(numbers) as Array<[TargetNumber, number | null]>).every(([name, value]) => {
    const { min, max } = TARGET_LIMITS[name];
    const has = (other: Partial<Record<TargetNumber, number | null>>) => other[name] === value;
    return value === null || (value >= min && value <= max) || known.some(has);
  });
}

const KIND_OF_MEASURE = { weight_reps: 'reps', bodyweight_reps: 'reps', duration: 'hold', distance_time: null } as const;

function checkBlock({ values, stepG }: PlannedBlockInput, exercise: Exercise | undefined, known: TargetValues[]): void {
  if (!exercise) throw invalid();
  if (values.kind !== KIND_OF_MEASURE[exercise.measure]) throw new AppError(400, 'measure_mismatch');
  const weighted = exercise.measure === 'weight_reps';
  if (weighted && stepG === 0) throw invalid();
  if (values.weightG !== null && !weighted && !exercise.takesAddedWeight) throw invalid();
  if (!withinLimits(values, known)) throw invalid();
}

/** Every id that was given has to be one of `known`, and is given once. */
function checkIds(given: Array<{ id?: string }>, known: string[]): void {
  const ids = given.flatMap(({ id }) => id ?? []);
  if (new Set(ids).size !== ids.length || ids.some((id) => !known.includes(id))) throw invalid();
}

/** Checks a program against what it held before, and gives the rows it is to hold. */
async function planContents(tx: Tx, programId: string, input: ProgramInput, before: BlockRow[]) {
  const inputBlocks = input.plannedWorkouts.flatMap((planned) => planned.blocks);
  checkIds(input.plannedWorkouts, before.map((row) => row.planned.id));
  checkIds(inputBlocks, before.map((row) => row.block.id));

  const exerciseIds = [...new Set(inputBlocks.map((block) => block.exerciseId))];
  const found = await tx
    .select({ id: exercises.id, measure: exercises.measure, takesAddedWeight: exercises.takesAddedWeight })
    .from(exercises)
    .where(inArray(exercises.id, exerciseIds));
  for (const block of inputBlocks) {
    const known = before.filter((row) => row.target.exerciseId === block.exerciseId).map((row) => row.target.values);
    checkBlock(block, found.find((exercise) => exercise.id === block.exerciseId), known);
  }
  for (const { blocks } of input.plannedWorkouts) {
    if (new Set(blocks.map(schemeOf)).size !== blocks.length) throw new AppError(400, 'duplicate_block');
  }

  const placed = input.plannedWorkouts.map((planned) => ({
    id: planned.id ?? randomUUID(),
    name: planned.name,
    blocks: planned.blocks.map((block) => ({ ...block, id: block.id ?? randomUUID() })),
  }));
  const assigned = assignTargets(
    programId,
    placed.flatMap((planned) => planned.blocks),
    new Map(before.map((row) => [row.block.id, row.target])),
  );
  const targetOf = new Map(assigned.flatMap(({ row, blockIds }) => blockIds.map((id) => [id, row.id] as const)));
  return {
    days: placed.map(({ id, name }, position) => ({ id, programId, position, name })),
    targets: assigned.map(({ row }) => row),
    blocks: placed.flatMap((planned) =>
      planned.blocks.map(({ id, restSeconds }, position) => ({
        id,
        plannedWorkoutId: planned.id,
        position,
        restSeconds,
        targetId: targetOf.get(id)!,
      })),
    ),
  };
}
type Contents = Awaited<ReturnType<typeof planContents>>;

const excluded = (column: { name: string }) => sql`excluded.${sql.identifier(column.name)}`;

/** Adds what is new and updates the rest in place, so that ids stay. */
async function writeContents(tx: Tx, contents: Contents): Promise<void> {
  await tx
    .insert(targets)
    .values(contents.targets)
    .onConflictDoUpdate({
      target: targets.id,
      set: {
        rule: excluded(targets.rule),
        stepG: excluded(targets.stepG),
        values: excluded(targets.values),
        missCount: excluded(targets.missCount),
      },
    });
  await tx
    .insert(plannedWorkouts)
    .values(contents.days)
    .onConflictDoUpdate({
      target: plannedWorkouts.id,
      set: { position: excluded(plannedWorkouts.position), name: excluded(plannedWorkouts.name) },
    });
  await tx
    .insert(plannedBlocks)
    .values(contents.blocks)
    .onConflictDoUpdate({
      target: plannedBlocks.id,
      set: {
        plannedWorkoutId: excluded(plannedBlocks.plannedWorkoutId),
        position: excluded(plannedBlocks.position),
        restSeconds: excluded(plannedBlocks.restSeconds),
        targetId: excluded(plannedBlocks.targetId),
      },
    });
}

/** Deletes what a program held before and no longer does. */
async function removeLeftOver(tx: Tx, before: BlockRow[], contents: Contents): Promise<void> {
  const gone = (held: Array<{ id: string }>, kept: Array<{ id: string }>) => {
    const ids = new Set(kept.map((row) => row.id));
    return held.map((row) => row.id).filter((id) => !ids.has(id));
  };
  await tx.delete(plannedBlocks).where(inArray(plannedBlocks.id, gone(before.map((row) => row.block), contents.blocks)));
  await tx.delete(plannedWorkouts).where(inArray(plannedWorkouts.id, gone(before.map((row) => row.planned), contents.days)));
  await tx.delete(targets).where(inArray(targets.id, gone(before.map((row) => row.target), contents.targets)));
}
