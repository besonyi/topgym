import {
  DEFAULT_REST_SECONDS,
  MAX_BLOCKS_PER_WORKOUT,
  type AddBlockInput,
  type SwapInput,
  type TargetState,
  type WorkoutView,
} from '@topgym/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import {
  exercises,
  plannedBlocks,
  plannedWorkouts,
  programs,
  targets,
  workoutBlocks,
  workouts,
  workoutSets,
} from '../db/schema';
import { AppError } from '../http/errors';
import { replaceExercise } from '../programs/replaceExercise';
import { lockProgram } from '../programs/service';
import { getWorkout } from './view';

export type WorkoutRow = typeof workouts.$inferSelect;
type BlockRow = typeof workoutBlocks.$inferSelect;
type ExerciseRow = typeof exercises.$inferSelect;

const invalid = () => new AppError(400, 'validation');
const notFound = () => new AppError(404, 'not_found');

/** The state of a target alone, as a block copies it and the rules change it. */
export const snapshotOf = ({ rule, stepG, values, missCount }: TargetState): TargetState => ({
  rule,
  stepG,
  values,
  missCount,
});

// Starting

/** Starts the next planned workout of a program, or a one-off workout without one. */
export function startWorkout(db: Db, personId: string, programId: string | undefined, at: Date): Promise<WorkoutView> {
  return db.transaction(async (tx) => {
    const program = programId === undefined ? null : await lockProgram(tx, personId, programId);
    for (;;) {
      const [inProgress] = await tx
        .select({ id: workouts.id })
        .from(workouts)
        .where(and(eq(workouts.personId, personId), isNull(workouts.finishedAt)));
      if (inProgress) throw new AppError(409, 'workout_in_progress', { workoutId: inProgress.id });
      if (program && program.status !== 'active') throw new AppError(409, 'program_not_active');

      const plannedWorkoutId = program?.nextPlannedWorkoutId ?? null;
      const [started] = await tx
        .insert(workouts)
        .values({
          personId,
          programId,
          plannedWorkoutId,
          programWeek: program?.week,
          name: await nameOf(tx, plannedWorkoutId),
          startedAt: at,
        })
        .onConflictDoNothing()
        .returning({ id: workouts.id });
      // Another one was started at the same moment: look again.
      if (!started) continue;

      if (plannedWorkoutId) await copyBlocks(tx, plannedWorkoutId, started.id);
      return getWorkout(tx, personId, started.id);
    }
  });
}

async function nameOf(tx: Tx, plannedWorkoutId: string | null): Promise<string> {
  if (plannedWorkoutId === null) return '';
  const [{ name }] = await tx
    .select({ name: plannedWorkouts.name })
    .from(plannedWorkouts)
    .where(eq(plannedWorkouts.id, plannedWorkoutId));
  return name;
}

async function copyBlocks(tx: Tx, plannedWorkoutId: string, workoutId: string): Promise<void> {
  const rows = await tx
    .select({ block: plannedBlocks, target: targets })
    .from(plannedBlocks)
    .innerJoin(targets, eq(targets.id, plannedBlocks.targetId))
    .where(eq(plannedBlocks.plannedWorkoutId, plannedWorkoutId));
  await tx.insert(workoutBlocks).values(
    rows.map(({ block, target }) => ({
      workoutId,
      position: block.position,
      restSeconds: block.restSeconds,
      exerciseId: target.exerciseId,
      originalExerciseId: target.exerciseId,
      plannedBlockId: block.id,
      targetId: target.id,
      targetSnapshot: snapshotOf(target),
    })),
  );
}

// Changing

/**
 * Locks a person's own workout until the transaction ends; 404 if it is not theirs. Its program,
 * if it still has one, is locked first: changes to a program reach the workouts that came from it,
 * so the other way round the two could wait for each other.
 */
export async function lockWorkout(tx: Tx, personId: string, id: string): Promise<WorkoutRow> {
  const owned = and(eq(workouts.id, id), eq(workouts.personId, personId));
  const programId = tx.select({ id: workouts.programId }).from(workouts).where(owned);
  await tx.select({ id: programs.id }).from(programs).where(eq(programs.id, sql`(${programId})`)).for('update');
  const [workout] = await tx.select().from(workouts).where(owned).for('update');
  if (!workout) throw notFound();
  return workout;
}

/** Locks it as `lockWorkout` does; 409 if it is finished. */
async function lockInProgress(tx: Tx, personId: string, id: string): Promise<WorkoutRow> {
  const workout = await lockWorkout(tx, personId, id);
  if (workout.finishedAt) throw new AppError(409, 'workout_finished');
  return workout;
}

/** One change to a person's own workout in progress: a transaction that holds the workout's row. */
function change(
  db: Db,
  personId: string,
  id: string,
  apply: (tx: Tx, workout: WorkoutRow) => Promise<void>,
): Promise<WorkoutView> {
  return db.transaction(async (tx) => {
    await apply(tx, await lockInProgress(tx, personId, id));
    return getWorkout(tx, personId, id);
  });
}

export async function discardWorkout(db: Db, personId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockInProgress(tx, personId, id);
    await tx.delete(workouts).where(eq(workouts.id, id));
  });
}

/** A block of this workout with its exercise; 404 for any other. */
export async function findBlock(
  tx: Tx,
  workoutId: string,
  id: string,
): Promise<{ block: BlockRow; exercise: ExerciseRow }> {
  const [found] = await tx
    .select({ block: workoutBlocks, exercise: exercises })
    .from(workoutBlocks)
    .innerJoin(exercises, eq(exercises.id, workoutBlocks.exerciseId))
    .where(and(eq(workoutBlocks.id, id), eq(workoutBlocks.workoutId, workoutId)));
  if (!found) throw notFound();
  return found;
}

// Blocks

/** The ids of a workout's blocks, in order. */
async function blockIds(tx: Tx, workoutId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: workoutBlocks.id })
    .from(workoutBlocks)
    .where(eq(workoutBlocks.workoutId, workoutId))
    .orderBy(workoutBlocks.position, workoutBlocks.id);
  return rows.map((row) => row.id);
}

/** Puts a block of a workout at a position among the others; past the end means last. */
async function place(tx: Tx, workoutId: string, id: string, position: number): Promise<void> {
  const order = (await blockIds(tx, workoutId)).filter((other) => other !== id);
  order.splice(position, 0, id);
  const ids = sql.join(order.map((one) => sql`${one}::uuid`), sql`, `);
  await tx
    .update(workoutBlocks)
    .set({ position: sql`array_position(array[${ids}], ${workoutBlocks.id}) - 1` })
    .where(eq(workoutBlocks.workoutId, workoutId));
}

/** An exercise whose sets can be logged; 400 for any other. */
async function loggableExercise(tx: Tx, id: string): Promise<ExerciseRow> {
  const [exercise] = await tx.select().from(exercises).where(eq(exercises.id, id));
  if (!exercise || exercise.measure === 'distance_time') throw invalid();
  return exercise;
}

/** Adds a block without a target. Its id comes from the phone, so sending it again changes nothing. */
export function addBlock(db: Db, personId: string, workoutId: string, input: AddBlockInput): Promise<WorkoutView> {
  return change(db, personId, workoutId, async (tx) => {
    const [held] = await tx
      .select({ workoutId: workoutBlocks.workoutId })
      .from(workoutBlocks)
      .where(eq(workoutBlocks.id, input.id));
    if (held && held.workoutId !== workoutId) throw notFound();
    if (held) return;
    const { id: exerciseId } = await loggableExercise(tx, input.exerciseId);
    const count = await tx.$count(workoutBlocks, eq(workoutBlocks.workoutId, workoutId));
    if (count >= MAX_BLOCKS_PER_WORKOUT) throw invalid();
    const created = await tx
      .insert(workoutBlocks)
      .values({
        id: input.id,
        workoutId,
        position: count,
        restSeconds: DEFAULT_REST_SECONDS,
        exerciseId,
        originalExerciseId: exerciseId,
      })
      .onConflictDoNothing()
      .returning({ id: workoutBlocks.id });
    // Another workout took the id since we looked.
    if (created.length === 0) throw notFound();
    await place(tx, workoutId, input.id, input.position);
  });
}

export function moveBlock(
  db: Db,
  personId: string,
  workoutId: string,
  blockId: string,
  position: number,
): Promise<WorkoutView> {
  return change(db, personId, workoutId, async (tx) => {
    const { block } = await findBlock(tx, workoutId, blockId);
    await place(tx, workoutId, block.id, position);
  });
}

/** Removes a block with its sets. One that is not in this workout counts as removed already. */
export function removeBlock(db: Db, personId: string, workoutId: string, blockId: string): Promise<WorkoutView> {
  return change(db, personId, workoutId, async (tx) => {
    await tx.delete(workoutBlocks).where(and(eq(workoutBlocks.id, blockId), eq(workoutBlocks.workoutId, workoutId)));
  });
}

/**
 * Swaps the exercise of a block without sets. For today only, the block keeps its target for when
 * its original exercise comes back; permanently, its planned block changes with it. Swapping to
 * the exercise the block already has changes nothing, unless it makes a swap for today permanent.
 */
export function swapExercise(
  db: Db,
  personId: string,
  workoutId: string,
  blockId: string,
  { exerciseId, permanent }: SwapInput,
): Promise<WorkoutView> {
  return change(db, personId, workoutId, async (tx, workout) => {
    const { block } = await findBlock(tx, workoutId, blockId);
    // An added block has no planned block to change.
    if (permanent && !block.targetSnapshot) throw invalid();
    const exercise = await loggableExercise(tx, exerciseId);
    if (exercise.id === block.exerciseId) {
      const forToday = block.exerciseId !== block.originalExerciseId;
      if (!permanent || !forToday || (await plannedExerciseOf(tx, block)) === exercise.id) return;
    } else if ((await tx.$count(workoutSets, eq(workoutSets.workoutBlockId, block.id))) > 0) {
      throw new AppError(409, 'block_has_sets');
    }
    const planned = permanent ? await swapInProgram(tx, workout, block, exercise) : {};
    await tx
      .update(workoutBlocks)
      .set({ exerciseId: exercise.id, ...planned })
      .where(eq(workoutBlocks.id, block.id));
  });
}

/** The exercise that the planned block of a block has now, if it is still there. */
async function plannedExerciseOf(tx: Tx, { plannedBlockId }: BlockRow): Promise<string | undefined> {
  if (!plannedBlockId) return undefined;
  const [planned] = await tx
    .select({ exerciseId: targets.exerciseId })
    .from(plannedBlocks)
    .innerJoin(targets, eq(targets.id, plannedBlocks.targetId))
    .where(eq(plannedBlocks.id, plannedBlockId));
  return planned?.exerciseId;
}

/** Changes the planned block that a block came from, and gives what the block then has of it. */
async function swapInProgram(
  tx: Tx,
  { programId }: WorkoutRow,
  { plannedBlockId, originalExerciseId }: BlockRow,
  exercise: ExerciseRow,
): Promise<Partial<BlockRow>> {
  if (!programId || !plannedBlockId) throw new AppError(409, 'program_changed');
  // The workout's lock includes that of its program.
  const target = await replaceExercise(tx, { programId, plannedBlockId, from: originalExerciseId, to: exercise });
  return { originalExerciseId: exercise.id, targetId: target.id, targetSnapshot: snapshotOf(target) };
}
