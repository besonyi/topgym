import { isDeepStrictEqual } from 'node:util';
import { applyResult, type FinishSummary, type RuleResult, type TargetChange, type TargetState } from '@topgym/shared';
import { and, eq, gt, inArray, isNull, ne, or } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import { exercises, targetChanges, targets, workoutBlocks, workouts, workoutSets } from '../db/schema';
import { AppError } from '../http/errors';
import { advanceProgram, lockProgram, writeTargetState } from '../programs/service';
import { lockWorkout, snapshotOf, type WorkoutRow } from './service';
import { getWorkout, SET_ORDER } from './view';

/**
 * Finishes a person's own workout: applies its results to the targets and moves the program on.
 * Finishing it again only gives the summary.
 */
export function finishWorkout(db: Db, personId: string, id: string, at: Date): Promise<FinishSummary> {
  return db.transaction(async (tx) => {
    const workout = await lockWorkout(tx, personId, id);
    if (!workout.finishedAt) {
      const blocks = tx.select({ id: workoutBlocks.id }).from(workoutBlocks).where(eq(workoutBlocks.workoutId, id));
      if ((await tx.$count(workoutSets, inArray(workoutSets.workoutBlockId, blocks))) === 0) {
        throw new AppError(409, 'empty_workout');
      }
      await applyResults(tx, id);
      await moveProgram(tx, workout);
      await tx.update(workouts).set({ finishedAt: at }).where(eq(workouts.id, id));
    }
    return { workout: await getWorkout(tx, personId, id), changes: await changesOf(tx, id) };
  });
}

/** Moves the program on, unless it is no longer where this workout started from. */
async function moveProgram(tx: Tx, { personId, programId, plannedWorkoutId, programWeek }: WorkoutRow): Promise<void> {
  if (!programId) return;
  const { status, week, nextPlannedWorkoutId } = await lockProgram(tx, personId, programId);
  if (status !== 'active' || nextPlannedWorkoutId !== plannedWorkoutId || week !== programWeek) return;
  await advanceProgram(tx, programId);
}

async function changesOf(tx: Tx, workoutId: string): Promise<TargetChange[]> {
  const rows = await tx
    .select({ exerciseId: workoutBlocks.exerciseId, change: targetChanges })
    .from(targetChanges)
    .innerJoin(workoutBlocks, eq(workoutBlocks.id, targetChanges.workoutBlockId))
    .where(eq(workoutBlocks.workoutId, workoutId))
    .orderBy(workoutBlocks.position, workoutBlocks.id);
  return rows.map(({ exerciseId, change: { outcome, dropped, before, after } }) => ({
    exerciseId,
    outcome,
    dropped,
    before: before.values,
    after: after.values,
    // The target itself starts again from 0 after a drop.
    misses: dropped ? before.missCount + 1 : after.missCount,
    rule: before.rule,
  }));
}

/** The working sets of some blocks, in the order the rules count them. */
function workingSets(tx: Tx, blockIds: string[]) {
  return tx
    .select()
    .from(workoutSets)
    .where(and(inArray(workoutSets.workoutBlockId, blockIds), eq(workoutSets.warmUp, false)))
    .orderBy(...SET_ORDER);
}

/** Judges each block that still has its own target, and records what that did to it. */
async function applyResults(tx: Tx, workoutId: string): Promise<void> {
  const rows = await tx
    .select({ block: workoutBlocks, exercise: exercises, target: targets })
    .from(workoutBlocks)
    .innerJoin(exercises, eq(exercises.id, workoutBlocks.exerciseId))
    .innerJoin(targets, eq(targets.id, workoutBlocks.targetId))
    .where(and(eq(workoutBlocks.workoutId, workoutId), eq(workoutBlocks.exerciseId, workoutBlocks.originalExerciseId)))
    .orderBy(workoutBlocks.position, workoutBlocks.id);
  const sets = await workingSets(tx, rows.map(({ block }) => block.id));
  const judged = rows.map((row) => ({ ...row, sets: sets.filter((set) => set.workoutBlockId === row.block.id) }));

  for (const targetId of new Set(judged.map(({ target }) => target.id))) {
    // Of two blocks with the same target, the first with a result counts.
    const sharing = judged.filter(({ target }) => target.id === targetId);
    const { block, exercise, target, sets: done } = sharing.find((row) => row.sets.length > 0) ?? sharing[0];
    const before = snapshotOf(target);
    // One that was changed by hand during the workout stays as it is.
    const result: RuleResult = isDeepStrictEqual(before, block.targetSnapshot)
      ? applyResult(before, done, exercise)
      : { outcome: 'none', dropped: false, next: before };
    const { outcome, dropped, next } = result;
    await tx.insert(targetChanges).values({ workoutBlockId: block.id, targetId, outcome, dropped, before, after: next });
    // An unchanged one must not raise the version of the program, which would refuse an open editor.
    if (!isDeepStrictEqual(before, next)) await writeTargetState(tx, targetId, next);
  }
}

/**
 * Judges a block of a finished workout again after a change to its sets. The target follows only
 * if it is what this workout made it, also after a change by hand and back, and no later workout
 * had a result for it; otherwise the recorded change stays too. The caller must already hold the
 * workout's lock, which includes that of its program: every other workout with this target needs it
 * to start or to change.
 */
export async function correctResult(tx: Tx, workout: WorkoutRow, blockId: string): Promise<void> {
  const [found] = await tx
    .select({ change: targetChanges, block: workoutBlocks, exercise: exercises, target: targets })
    .from(targetChanges)
    .innerJoin(workoutBlocks, eq(workoutBlocks.id, targetChanges.workoutBlockId))
    .innerJoin(exercises, eq(exercises.id, workoutBlocks.exerciseId))
    .innerJoin(targets, eq(targets.id, targetChanges.targetId))
    .where(eq(targetChanges.workoutBlockId, blockId));
  if (!found) return;
  const { change, block, exercise, target } = found;
  // Without a result there was nothing to judge, so what it is judged by now is what was copied.
  const hadResult = change.outcome !== 'none';
  const before = hadResult ? change.before : block.targetSnapshot;
  const current = snapshotOf(target);
  if (!before || !isDeepStrictEqual(current, hadResult ? change.after : before)) return;
  if (await hasLaterResult(tx, target.id, workout)) return;

  const { outcome, dropped, next } = applyResult(before, await workingSets(tx, [blockId]), exercise);
  await tx
    .update(targetChanges)
    .set({ outcome, dropped, before, after: next })
    .where(eq(targetChanges.workoutBlockId, blockId));
  if (isDeepStrictEqual(current, next)) return;
  await writeTargetState(tx, target.id, next);
  await passOn(tx, target.id, workout, current, next);
}

/**
 * Gives a corrected target to what was copied from it after this workout, so that the correction
 * is not taken for a change by hand: the workout in progress, also if it has sets already, which
 * are then judged by the corrected target, and the workouts finished later, none of which had a
 * result for it. Only a copy that is equal to what the target was follows; any other stays as it is.
 */
async function passOn(tx: Tx, targetId: string, workout: WorkoutRow, from: TargetState, to: TargetState): Promise<void> {
  const ownExercise = eq(workoutBlocks.exerciseId, workoutBlocks.originalExerciseId);
  const copies = await tx
    .select({ id: workoutBlocks.id })
    .from(workoutBlocks)
    .innerJoin(workouts, eq(workouts.id, workoutBlocks.workoutId))
    .where(
      and(
        eq(workoutBlocks.targetId, targetId),
        eq(workoutBlocks.targetSnapshot, from),
        // In the one in progress, a block that is swapped for today can still be swapped back.
        or(isNull(workouts.finishedAt), and(finishedAfter(workout), ownExercise)),
      ),
    );
  const ids = copies.map(({ id }) => id);
  await tx.update(workoutBlocks).set({ targetSnapshot: to }).where(inArray(workoutBlocks.id, ids));
  await tx.update(targetChanges).set({ before: to, after: to }).where(inArray(targetChanges.workoutBlockId, ids));
}

const finishedAfter = ({ id, finishedAt }: WorkoutRow) =>
  or(gt(workouts.finishedAt, finishedAt!), and(eq(workouts.finishedAt, finishedAt!), gt(workouts.id, id)));

async function hasLaterResult(tx: Tx, targetId: string, workout: WorkoutRow): Promise<boolean> {
  const [later] = await tx
    .select({ id: workouts.id })
    .from(targetChanges)
    .innerJoin(workoutBlocks, eq(workoutBlocks.id, targetChanges.workoutBlockId))
    .innerJoin(workouts, eq(workouts.id, workoutBlocks.workoutId))
    .where(and(eq(targetChanges.targetId, targetId), ne(targetChanges.outcome, 'none'), finishedAfter(workout)))
    .limit(1);
  return later !== undefined;
}
