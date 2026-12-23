import { createHash } from 'node:crypto';
import type { ExerciseList } from '@topgym/shared';
import type { FastifyInstance } from 'fastify';
import { exercises } from '../db/schema';
import { requirePerson } from '../http/auth';

/** Weak, because a proxy may compress the answer. */
const etagOf = (body: string) => `W/"${createHash('sha256').update(body).digest('base64url')}"`;

/** Whether an If-None-Match header names this ETag; by its rules weak and strong ones are equal. */
function names(ifNoneMatch: string | undefined, etag: string): boolean {
  const opaque = (tag: string) => tag.trim().replace(/^W\//, '');
  return (ifNoneMatch ?? '').split(',').some((tag) => opaque(tag) === opaque(etag));
}

export function registerExerciseRoutes(app: FastifyInstance): void {
  const { db } = app.deps;

  // The full list: the phone searches and filters it, and asks again only for a changed one.
  app.get('/api/exercises', async (request, reply) => {
    await requirePerson(request);
    const list: ExerciseList = {
      exercises: await db.select().from(exercises).orderBy(exercises.nameEn, exercises.id),
    };
    const body = JSON.stringify(list);
    const etag = etagOf(body);
    reply.header('etag', etag).header('cache-control', 'private, no-cache');
    if (names(request.headers['if-none-match'], etag)) return reply.status(304).send();
    return reply.type('application/json; charset=utf-8').send(body);
  });
}
