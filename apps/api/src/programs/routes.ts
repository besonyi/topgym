import {
  programInputSchema,
  programUpdateSchema,
  skipSchema,
  type ProgramList,
  type ProgramView,
} from '@topgym/shared';
import type { FastifyInstance } from 'fastify';
import { requirePerson } from '../http/auth';
import { idParam } from '../http/params';
import {
  activateProgram,
  createProgram,
  deactivateProgram,
  deleteProgram,
  getProgram,
  listPrograms,
  restartProgram,
  skipPlannedWorkout,
  updateProgram,
} from './service';

/** The largest allowed program is over the limit that other requests are held to. */
const PROGRAM_BODY = { bodyLimit: 256 * 1024 };

const ACTIONS = {
  activate: activateProgram,
  deactivate: deactivateProgram,
  restart: restartProgram,
};

export function registerProgramRoutes(app: FastifyInstance): void {
  const { db } = app.deps;

  app.get('/api/programs', async (request): Promise<ProgramList> => {
    const person = await requirePerson(request);
    return { programs: await listPrograms(db, person.id) };
  });

  app.post('/api/programs', PROGRAM_BODY, async (request): Promise<ProgramView> => {
    const person = await requirePerson(request);
    return createProgram(db, person.id, programInputSchema.parse(request.body));
  });

  app.get('/api/programs/:id', async (request): Promise<ProgramView> => {
    const person = await requirePerson(request);
    return getProgram(db, person.id, idParam(request.params));
  });

  app.put('/api/programs/:id', PROGRAM_BODY, async (request): Promise<ProgramView> => {
    const person = await requirePerson(request);
    return updateProgram(db, person.id, idParam(request.params), programUpdateSchema.parse(request.body));
  });

  app.delete('/api/programs/:id', async (request, reply) => {
    const person = await requirePerson(request);
    await deleteProgram(db, person.id, idParam(request.params));
    return reply.status(204).send();
  });

  app.post('/api/programs/:id/skip', async (request): Promise<ProgramView> => {
    const person = await requirePerson(request);
    const { plannedWorkoutId } = skipSchema.parse(request.body);
    return skipPlannedWorkout(db, person.id, idParam(request.params), plannedWorkoutId);
  });

  for (const [name, act] of Object.entries(ACTIONS)) {
    app.post(`/api/programs/:id/${name}`, async (request): Promise<ProgramView> => {
      const person = await requirePerson(request);
      return act(db, person.id, idParam(request.params));
    });
  }
}
