import {
  addBlockSchema,
  moveBlockSchema,
  setInputSchema,
  startWorkoutSchema,
  swapSchema,
  type FinishSummary,
  type WorkoutView,
} from '@topgym/shared';
import type { FastifyInstance } from 'fastify';
import { requirePerson } from '../http/auth';
import { idParam } from '../http/params';
import { finishWorkout } from './finish';
import { addBlock, discardWorkout, moveBlock, removeBlock, startWorkout, swapExercise } from './service';
import { deleteSet, putSet } from './sets';
import { getCurrentWorkout, getWorkout } from './view';

export function registerWorkoutRoutes(app: FastifyInstance): void {
  const { db, clock } = app.deps;

  app.post('/api/workouts', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    const { programId } = startWorkoutSchema.parse(request.body);
    return startWorkout(db, person.id, programId, clock.now());
  });

  app.get('/api/workouts/current', async (request): Promise<WorkoutView | null> => {
    const person = await requirePerson(request);
    return getCurrentWorkout(db, person.id);
  });

  app.get('/api/workouts/:id', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    return getWorkout(db, person.id, idParam(request.params));
  });

  app.post('/api/workouts/:id/finish', async (request): Promise<FinishSummary> => {
    const person = await requirePerson(request);
    return finishWorkout(db, person.id, idParam(request.params), clock.now());
  });

  app.delete('/api/workouts/:id', async (request, reply) => {
    const person = await requirePerson(request);
    await discardWorkout(db, person.id, idParam(request.params));
    return reply.status(204).send();
  });

  app.put('/api/workouts/:id/sets/:setId', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    const [id, setId] = [idParam(request.params), idParam(request.params, 'setId')];
    return putSet(db, person.id, id, setId, setInputSchema.parse(request.body), clock.now());
  });

  app.delete('/api/workouts/:id/sets/:setId', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    return deleteSet(db, person.id, idParam(request.params), idParam(request.params, 'setId'));
  });

  app.post('/api/workouts/:id/blocks', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    return addBlock(db, person.id, idParam(request.params), addBlockSchema.parse(request.body));
  });

  app.patch('/api/workouts/:id/blocks/:blockId', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    const [id, blockId] = [idParam(request.params), idParam(request.params, 'blockId')];
    return moveBlock(db, person.id, id, blockId, moveBlockSchema.parse(request.body).position);
  });

  app.delete('/api/workouts/:id/blocks/:blockId', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    return removeBlock(db, person.id, idParam(request.params), idParam(request.params, 'blockId'));
  });

  app.post('/api/workouts/:id/blocks/:blockId/swap', async (request): Promise<WorkoutView> => {
    const person = await requirePerson(request);
    const [id, blockId] = [idParam(request.params), idParam(request.params, 'blockId')];
    return swapExercise(db, person.id, id, blockId, swapSchema.parse(request.body));
  });
}
