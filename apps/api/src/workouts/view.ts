import { WORKOUTS_PER_PAGE, type ListedWorkout, type SetView, type WorkoutView } from '@topgym/shared';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import { workoutBlocks, workouts, workoutSets } from '../db/schema';
import { AppError } from '../http/errors';

type SetRow = typeof workoutSets.$inferSelect;

export const toSetView = ({ workoutBlockId: _workoutBlockId, loggedAt, ...set }: SetRow): SetView => ({
  ...set,
  loggedAt: loggedAt.toISOString(),
});

/** The order of the sets of one block. */
export const SET_ORDER = [workoutSets.position, workoutSets.loggedAt, workoutSets.id];

/** Per exercise, the working sets of this person's latest workout finished before this one that has any. */
async function lastSetsOf(db: Db | Tx, personId: string, workout: ListedWorkout): Promise<Map<string, SetView[]>> {
  const exerciseIds = [...new Set(workout.blocks.map((block) => block.exerciseId))];
  const finishedAt = workout.finishedAt === null ? undefined : new Date(workout.finishedAt);
  const latest = db
    .selectDistinctOn([workoutBlocks.exerciseId], { workoutId: workouts.id, exerciseId: workoutBlocks.exerciseId })
    .from(workouts)
    .innerJoin(workoutBlocks, eq(workoutBlocks.workoutId, workouts.id))
    .innerJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(
      and(
        eq(workouts.personId, personId),
        isNotNull(workouts.finishedAt),
        finishedAt &&
          or(
            lt(workouts.finishedAt, finishedAt),
            and(eq(workouts.finishedAt, finishedAt), lt(workouts.id, workout.id)),
          ),
        inArray(workoutBlocks.exerciseId, exerciseIds),
        eq(workoutSets.warmUp, false),
      ),
    )
    .orderBy(workoutBlocks.exerciseId, desc(workouts.finishedAt), desc(workouts.id))
    .as('latest');
  const rows = await db
    .select({ exerciseId: workoutBlocks.exerciseId, set: workoutSets })
    .from(latest)
    .innerJoin(
      workoutBlocks,
      and(eq(workoutBlocks.workoutId, latest.workoutId), eq(workoutBlocks.exerciseId, latest.exerciseId)),
    )
    .innerJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(eq(workoutSets.warmUp, false))
    .orderBy(workoutBlocks.position, workoutBlocks.id, ...SET_ORDER);

  const found = new Map<string, SetView[]>();
  for (const { exerciseId, set } of rows) {
    found.set(exerciseId, [...(found.get(exerciseId) ?? []), toSetView(set)]);
  }
  return found;
}

/** The workouts that `where` finds among this person's own, newest first. */
async function findWorkouts(db: Db | Tx, personId: string, where: SQL | undefined): Promise<ListedWorkout[]> {
  // A single statement, so that a workout and its contents always match.
  const rows = await db
    .select({ workout: workouts, block: workoutBlocks, set: workoutSets })
    .from(workouts)
    .leftJoin(workoutBlocks, eq(workoutBlocks.workoutId, workouts.id))
    .leftJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(and(eq(workouts.personId, personId), where))
    .orderBy(desc(workouts.finishedAt), desc(workouts.id), workoutBlocks.position, workoutBlocks.id, ...SET_ORDER);
  const found: ListedWorkout[] = [];
  for (const { workout, block, set } of rows) {
    if (found.at(-1)?.id !== workout.id) {
      const { id, name, programId, startedAt, finishedAt } = workout;
      found.push({
        id,
        name,
        programId,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt?.toISOString() ?? null,
        blocks: [],
      });
    }
    if (!block) continue;
    const { blocks } = found.at(-1)!;
    if (blocks.at(-1)?.id !== block.id) {
      const { id, exerciseId, restSeconds, originalExerciseId, targetSnapshot } = block;
      const swapped = exerciseId !== originalExerciseId;
      const own = swapped ? null : targetSnapshot;
      const target = own?.values ?? null;
      blocks.push({ id, exerciseId, restSeconds, swapped, target, stepG: own?.stepG ?? null, sets: [] });
    }
    if (set) blocks.at(-1)!.sets.push(toSetView(set));
  }
  return found;
}

/** The one workout that `where` finds among this person's own, with what was done the time before. */
async function findView(db: Db | Tx, personId: string, where: SQL): Promise<WorkoutView | null> {
  const [workout] = await findWorkouts(db, personId, where);
  if (!workout) return null;
  const lastSets = workout.blocks.length > 0 ? await lastSetsOf(db, personId, workout) : new Map<string, SetView[]>();
  return {
    ...workout,
    blocks: workout.blocks.map((block) => ({ ...block, lastSets: lastSets.get(block.exerciseId) ?? [] })),
  };
}

export async function getWorkout(db: Db | Tx, personId: string, id: string): Promise<WorkoutView> {
  const view = await findView(db, personId, eq(workouts.id, id));
  if (!view) throw new AppError(404, 'not_found');
  return view;
}

/** The workout in progress, if there is one. */
export function getCurrentWorkout(db: Db | Tx, personId: string): Promise<WorkoutView | null> {
  return findView(db, personId, isNull(workouts.finishedAt));
}

/** A page of this person's finished workouts, newest first: the latest, or those finished before a moment. */
export function listWorkouts(db: Db, personId: string, before?: Date): Promise<ListedWorkout[]> {
  const page = db
    .select({ id: workouts.id })
    .from(workouts)
    .where(
      and(
        eq(workouts.personId, personId),
        isNotNull(workouts.finishedAt),
        before && lt(workouts.finishedAt, before),
      ),
    )
    .orderBy(desc(workouts.finishedAt), desc(workouts.id))
    .limit(WORKOUTS_PER_PAGE);
  return findWorkouts(db, personId, inArray(workouts.id, page));
}
