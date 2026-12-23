import { WORKOUTS_PER_PAGE, type SetView, type WorkoutBlockView, type WorkoutView } from '@topgym/shared';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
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

const lastSetsKey = (workoutId: string, exerciseId: string) => `${workoutId} ${exerciseId}`;

/**
 * For each exercise of these workouts, the working sets of the same person's latest workout
 * finished before it that has any, by `lastSetsKey`.
 */
async function lastSetsOf(db: Db | Tx, workoutIds: string[]): Promise<Map<string, SetView[]>> {
  const shown = alias(workouts, 'shown');
  const shownBlocks = alias(workoutBlocks, 'shown_blocks');
  const latest = db
    .selectDistinctOn([shown.id, workoutBlocks.exerciseId], {
      shownId: sql<string>`${shown.id}`.as('shown_id'),
      workoutId: workouts.id,
      exerciseId: workoutBlocks.exerciseId,
    })
    .from(shown)
    .innerJoin(shownBlocks, eq(shownBlocks.workoutId, shown.id))
    .innerJoin(
      workouts,
      and(
        eq(workouts.personId, shown.personId),
        isNotNull(workouts.finishedAt),
        or(
          isNull(shown.finishedAt),
          sql`(${workouts.finishedAt}, ${workouts.id}) < (${shown.finishedAt}, ${shown.id})`,
        ),
      ),
    )
    .innerJoin(
      workoutBlocks,
      and(eq(workoutBlocks.workoutId, workouts.id), eq(workoutBlocks.exerciseId, shownBlocks.exerciseId)),
    )
    .innerJoin(workoutSets, and(eq(workoutSets.workoutBlockId, workoutBlocks.id), eq(workoutSets.warmUp, false)))
    .where(inArray(shown.id, workoutIds))
    .orderBy(shown.id, workoutBlocks.exerciseId, desc(workouts.finishedAt), desc(workouts.id))
    .as('latest');
  const rows = await db
    .select({ shownId: latest.shownId, exerciseId: workoutBlocks.exerciseId, set: workoutSets })
    .from(latest)
    .innerJoin(
      workoutBlocks,
      and(eq(workoutBlocks.workoutId, latest.workoutId), eq(workoutBlocks.exerciseId, latest.exerciseId)),
    )
    .innerJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(eq(workoutSets.warmUp, false))
    .orderBy(workoutBlocks.position, workoutBlocks.id, ...SET_ORDER);

  const found = new Map<string, SetView[]>();
  for (const { shownId, exerciseId, set } of rows) {
    const key = lastSetsKey(shownId, exerciseId);
    found.set(key, [...(found.get(key) ?? []), toSetView(set)]);
  }
  return found;
}

/** The workouts that `where` finds among this person's own, newest first. */
async function findViews(db: Db | Tx, personId: string, where: SQL | undefined): Promise<WorkoutView[]> {
  // A single statement, so that a workout and its contents always match.
  const rows = await db
    .select({ workout: workouts, block: workoutBlocks, set: workoutSets })
    .from(workouts)
    .leftJoin(workoutBlocks, eq(workoutBlocks.workoutId, workouts.id))
    .leftJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(and(eq(workouts.personId, personId), where))
    .orderBy(desc(workouts.finishedAt), desc(workouts.id), workoutBlocks.position, workoutBlocks.id, ...SET_ORDER);
  if (rows.length === 0) return [];

  const lastSets = await lastSetsOf(db, [...new Set(rows.map(({ workout }) => workout.id))]);
  const views: WorkoutView[] = [];
  for (const { workout, block, set } of rows) {
    if (views.at(-1)?.id !== workout.id) {
      const { id, name, programId, startedAt, finishedAt } = workout;
      views.push({
        id,
        name,
        programId,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt?.toISOString() ?? null,
        blocks: [],
      });
    }
    const { blocks } = views.at(-1)!;
    if (!block) continue;
    if (blocks.at(-1)?.id !== block.id) blocks.push(toBlockView(block, lastSets));
    if (set) blocks.at(-1)!.sets.push(toSetView(set));
  }
  return views;
}

function toBlockView(block: typeof workoutBlocks.$inferSelect, lastSets: Map<string, SetView[]>): WorkoutBlockView {
  const { id, workoutId, exerciseId, restSeconds, originalExerciseId, targetSnapshot } = block;
  const swapped = exerciseId !== originalExerciseId;
  return {
    id,
    exerciseId,
    restSeconds,
    swapped,
    target: swapped ? null : (targetSnapshot?.values ?? null),
    lastSets: lastSets.get(lastSetsKey(workoutId, exerciseId)) ?? [],
    sets: [],
  };
}

export async function getWorkout(db: Db | Tx, personId: string, id: string): Promise<WorkoutView> {
  const [view] = await findViews(db, personId, eq(workouts.id, id));
  if (!view) throw new AppError(404, 'not_found');
  return view;
}

/** The workout in progress, if there is one. */
export async function getCurrentWorkout(db: Db | Tx, personId: string): Promise<WorkoutView | null> {
  const [view] = await findViews(db, personId, isNull(workouts.finishedAt));
  return view ?? null;
}

/** A page of this person's finished workouts, newest first: the latest, or those finished before a moment. */
export function listWorkouts(db: Db, personId: string, before?: Date): Promise<WorkoutView[]> {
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
  return findViews(db, personId, inArray(workouts.id, page));
}
