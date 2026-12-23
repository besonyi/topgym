import {
  exerciseIdSchema,
  workoutListSchema,
  type ExerciseHistory,
  type ExerciseHistoryEntry,
  type WorkoutList,
} from '@topgym/shared';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client';
import { exercises, workoutBlocks, workouts, workoutSets } from '../db/schema';
import { requirePerson } from '../http/auth';
import { AppError } from '../http/errors';
import { listWorkouts, SET_ORDER, toSetView } from '../workouts/view';

export function registerHistoryRoutes(app: FastifyInstance): void {
  const { db } = app.deps;

  app.get('/api/workouts', async (request): Promise<WorkoutList> => {
    const person = await requirePerson(request);
    const { before } = workoutListSchema.parse(request.query);
    return { workouts: await listWorkouts(db, person.id, before) };
  });

  app.get('/api/exercises/:id/history', async (request): Promise<ExerciseHistory> => {
    const person = await requirePerson(request);
    const { data: exerciseId } = exerciseIdSchema.safeParse((request.params as { id: string }).id);
    if (!exerciseId || (await db.$count(exercises, eq(exercises.id, exerciseId))) === 0) {
      throw new AppError(404, 'not_found');
    }
    return { entries: await entriesOf(db, person.id, exerciseId) };
  });
}

/** What this person did of an exercise, per finished workout, newest first. */
async function entriesOf(db: Db, personId: string, exerciseId: string): Promise<ExerciseHistoryEntry[]> {
  const rows = await db
    .select({ workoutId: workouts.id, finishedAt: workouts.finishedAt, set: workoutSets })
    .from(workouts)
    .innerJoin(workoutBlocks, eq(workoutBlocks.workoutId, workouts.id))
    .innerJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(
      and(
        eq(workouts.personId, personId),
        isNotNull(workouts.finishedAt),
        eq(workoutBlocks.exerciseId, exerciseId),
        eq(workoutSets.warmUp, false),
      ),
    )
    .orderBy(desc(workouts.finishedAt), desc(workouts.id), workoutBlocks.position, workoutBlocks.id, ...SET_ORDER);
  const entries: ExerciseHistoryEntry[] = [];
  for (const { workoutId, finishedAt, set } of rows) {
    if (entries.at(-1)?.workoutId !== workoutId) {
      entries.push({ workoutId, finishedAt: finishedAt!.toISOString(), sets: [] });
    }
    entries.at(-1)!.sets.push(toSetView(set));
  }
  return entries;
}
