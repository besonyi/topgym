import type { SetView, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { and, desc, eq, inArray, isNotNull, isNull, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../db/client';
import { workoutBlocks, workouts, workoutSets } from '../db/schema';
import { AppError } from '../http/errors';

type SetRow = typeof workoutSets.$inferSelect;

const toSetView = ({ workoutBlockId: _workoutBlockId, loggedAt, ...set }: SetRow): SetView => ({
  ...set,
  loggedAt: loggedAt.toISOString(),
});

const SET_ORDER = [workoutSets.position, workoutSets.loggedAt, workoutSets.id];

/** Per exercise, the working sets of this person's latest finished workout that has any. */
async function lastSetsOf(db: Db | Tx, personId: string, exerciseIds: string[]): Promise<Map<string, SetView[]>> {
  const latest = db
    .selectDistinctOn([workoutBlocks.exerciseId], { workoutId: workouts.id, exerciseId: workoutBlocks.exerciseId })
    .from(workouts)
    .innerJoin(workoutBlocks, eq(workoutBlocks.workoutId, workouts.id))
    .innerJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(
      and(
        eq(workouts.personId, personId),
        isNotNull(workouts.finishedAt),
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
    .orderBy(...SET_ORDER);

  const found = new Map<string, SetView[]>();
  for (const { exerciseId, set } of rows) {
    found.set(exerciseId, [...(found.get(exerciseId) ?? []), toSetView(set)]);
  }
  return found;
}

/** The one workout that `where` finds among this person's own. */
async function findView(db: Db | Tx, personId: string, where: SQL): Promise<WorkoutView | null> {
  // A single statement, so that a workout and its contents always match.
  const rows = await db
    .select({ workout: workouts, block: workoutBlocks, set: workoutSets })
    .from(workouts)
    .leftJoin(workoutBlocks, eq(workoutBlocks.workoutId, workouts.id))
    .leftJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(and(eq(workouts.personId, personId), where))
    .orderBy(workoutBlocks.position, workoutBlocks.id, ...SET_ORDER);
  if (rows.length === 0) return null;

  const exerciseIds = [...new Set(rows.flatMap(({ block }) => block?.exerciseId ?? []))];
  const lastSets = exerciseIds.length > 0 ? await lastSetsOf(db, personId, exerciseIds) : new Map<string, SetView[]>();
  const blocks: WorkoutBlockView[] = [];
  for (const { block, set } of rows) {
    if (!block) continue;
    if (blocks.at(-1)?.id !== block.id) {
      const { id, exerciseId, restSeconds, originalExerciseId, targetSnapshot } = block;
      const swapped = exerciseId !== originalExerciseId;
      const target = swapped ? null : (targetSnapshot?.values ?? null);
      blocks.push({ id, exerciseId, restSeconds, swapped, target, lastSets: lastSets.get(exerciseId) ?? [], sets: [] });
    }
    if (set) blocks.at(-1)!.sets.push(toSetView(set));
  }
  const { id, name, programId, startedAt, finishedAt } = rows[0].workout;
  return {
    id,
    name,
    programId,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt?.toISOString() ?? null,
    blocks,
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
