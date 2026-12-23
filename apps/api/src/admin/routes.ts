import {
  createPersonSchema,
  updatePersonSchema,
  type PeopleList,
  type TemporaryPassword,
} from '@topgym/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword, temporaryPassword } from '../auth/passwords';
import type { SignInLimits } from '../auth/routes';
import { endSignInsOf } from '../auth/sessions';
import { people } from '../db/schema';
import { requireAdmin } from '../http/auth';
import { AppError } from '../http/errors';

/** The person id of the URL; an id that could not be one is answered like an unknown one. */
function personId(params: unknown): string {
  const parsed = z.object({ id: z.uuid().toLowerCase() }).safeParse(params);
  if (!parsed.success) throw new AppError(404, 'not_found');
  return parsed.data.id;
}

export function registerAdminRoutes(app: FastifyInstance, signInLimits: SignInLimits): void {
  app.register(async (admin) => adminRoutes(admin, signInLimits), { prefix: '/api/admin' });
}

function adminRoutes(app: FastifyInstance, signInLimits: SignInLimits): void {
  const { db, clock } = app.deps;

  app.decorateRequest('adminId', '');
  // Before the body is read, so that for anyone else no answer differs from a missing route.
  app.addHook('onRequest', async (request) => {
    request.adminId = (await requireAdmin(request)).id;
  });

  app.get('/people', async (): Promise<PeopleList> => {
    const rows = await db
      .select({
        id: people.id,
        username: people.username,
        disabledAt: people.disabledAt,
        mustChangePassword: people.mustChangePassword,
      })
      .from(people)
      .orderBy(people.username);
    return { people: rows.map(({ disabledAt, ...person }) => ({ ...person, disabled: disabledAt !== null })) };
  });

  app.post('/people', async (request): Promise<TemporaryPassword> => {
    const { username } = createPersonSchema.parse(request.body);
    const password = temporaryPassword();
    const created = await db
      .insert(people)
      .values({ username, passwordHash: await hashPassword(password), mustChangePassword: true })
      .onConflictDoNothing({ target: people.username })
      .returning({ id: people.id });
    if (created.length === 0) throw new AppError(409, 'username_taken');
    return { temporaryPassword: password };
  });

  app.post('/people/:id/reset-password', async (request): Promise<TemporaryPassword> => {
    const id = personId(request.params);
    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);
    const username = await db.transaction(async (tx) => {
      // The row first, then the sign-ins: a sign-in in progress holds or waits for the row, so it
      // is either ended here or sees the new password.
      const changed = await tx
        .update(people)
        .set({ passwordHash, mustChangePassword: true })
        .where(eq(people.id, id))
        .returning({ username: people.username });
      if (changed.length === 0) throw new AppError(404, 'not_found');
      await endSignInsOf(tx, id);
      return changed[0].username;
    });
    // Someone locked out by wrong guesses can use the temporary password at once.
    signInLimits.clearFailuresOf(username);
    return { temporaryPassword: password };
  });

  app.patch('/people/:id', async (request, reply) => {
    const id = personId(request.params);
    const { disabled } = updatePersonSchema.parse(request.body);
    if (disabled && id === request.adminId) throw new AppError(409, 'cannot_disable_self');
    await db.transaction(async (tx) => {
      // The row first, then the sign-ins, as for a password reset.
      const changed = await tx
        .update(people)
        .set({ disabledAt: disabled ? clock.now() : null })
        .where(eq(people.id, id))
        .returning({ id: people.id });
      if (changed.length === 0) throw new AppError(404, 'not_found');
      if (disabled) await endSignInsOf(tx, id);
    });
    return reply.status(204).send();
  });
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set on admin routes only. */
    adminId: string;
  }
}
