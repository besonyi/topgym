import { MAX_SETS_PER_BLOCK, type SetInput, type WorkoutView } from '@topgym/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import { exercises, workoutBlocks, workoutSets } from '../db/schema';
import { AppError } from '../http/errors';
import { correctResult } from './finish';
import { findBlock, lockWorkout } from './service';
import { getWorkout } from './view';

type Exercise = Pick<typeof exercises.$inferSelect, 'measure' | 'takesAddedWeight'>;

const invalid = () => new AppError(400, 'validation');
const notFound = () => new AppError(404, 'not_found');

/** The numbers of a set as they are stored; 400 if they do not fit how the exercise is measured. */
function measured({ reps, seconds, weightG }: SetInput, { measure, takesAddedWeight }: Exercise) {
  const isHold = measure === 'duration';
  if ((seconds !== null) !== isHold || (reps !== null) === isHold) throw invalid();
  if (measure === 'weight_reps') {
    if (weightG === null) throw invalid();
    return { reps, seconds, weightG };
  }
  if (weightG !== null && !takesAddedWeight) throw invalid();
  // No added weight is one thing, not two.
  return { reps, seconds, weightG: weightG === 0 ? null : weightG };
}

/**
 * One change to the sets of a person's own workout: a transaction that holds the workout's row.
 * `apply` gives the block it changed. In a finished workout that is a correction, and the block's
 * result is judged again.
 */
function changeSets(
  db: Db,
  personId: string,
  workoutId: string,
  apply: (tx: Tx) => Promise<string | undefined>,
): Promise<WorkoutView> {
  return db.transaction(async (tx) => {
    const workout = await lockWorkout(tx, personId, workoutId);
    const blockId = await apply(tx);
    if (workout.finishedAt && blockId) await correctResult(tx, workout, blockId);
    return getWorkout(tx, personId, workoutId);
  });
}

/** Creates or changes a set. Its id comes from the phone, so sending it again changes nothing. */
export function putSet(
  db: Db,
  personId: string,
  workoutId: string,
  setId: string,
  input: SetInput,
  at: Date,
): Promise<WorkoutView> {
  return changeSets(db, personId, workoutId, async (tx) => {
    const [held] = await tx
      .select({ blockId: workoutBlocks.id, workoutId: workoutBlocks.workoutId })
      .from(workoutSets)
      .innerJoin(workoutBlocks, eq(workoutBlocks.id, workoutSets.workoutBlockId))
      .where(eq(workoutSets.id, setId));
    if (held && held.workoutId !== workoutId) throw notFound();
    const { block, exercise } = await findBlock(tx, workoutId, input.blockId);
    if (held && held.blockId !== block.id) throw invalid();
    if (input.exerciseId !== exercise.id) throw new AppError(409, 'exercise_changed');
    const values = { ...measured(input, exercise), position: input.position, warmUp: input.warmUp };

    if (held) {
      await tx.update(workoutSets).set(values).where(eq(workoutSets.id, setId));
      return block.id;
    }
    const inBlock = await tx.$count(workoutSets, eq(workoutSets.workoutBlockId, block.id));
    if (inBlock >= MAX_SETS_PER_BLOCK) throw invalid();
    const created = await tx
      .insert(workoutSets)
      .values({ id: setId, workoutBlockId: block.id, ...values, loggedAt: at })
      .onConflictDoNothing()
      .returning({ id: workoutSets.id });
    // Another workout took the id since we looked.
    if (created.length === 0) throw notFound();
    return block.id;
  });
}

/** A set that is not in this workout counts as deleted already. */
export function deleteSet(db: Db, personId: string, workoutId: string, setId: string): Promise<WorkoutView> {
  return changeSets(db, personId, workoutId, async (tx) => {
    const blocks = tx.select({ id: workoutBlocks.id }).from(workoutBlocks).where(eq(workoutBlocks.workoutId, workoutId));
    const [deleted] = await tx
      .delete(workoutSets)
      .where(and(eq(workoutSets.id, setId), inArray(workoutSets.workoutBlockId, blocks)))
      .returning({ blockId: workoutSets.workoutBlockId });
    return deleted?.blockId;
  });
}
