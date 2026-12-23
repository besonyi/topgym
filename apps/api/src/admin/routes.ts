import {
  createPersonSchema,
  updatePersonSchema,
  type PeopleList,
  type TemporaryPassword,
} from '@topgym/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { SignInLimits } from '../auth/routes';
import { endSignInsOf } from '../auth/sessions';
import { people } from '../db/schema';
import { requireAdmin } from '../http/auth';
import { AppError } from '../http/errors';
import { idParam } from '../http/params';
import { createAccount, resetPassword } from './accounts';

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
    const password = await createAccount(db, { username });
    if (password === null) throw new AppError(409, 'username_taken');
    return { temporaryPassword: password };
  });

  app.post('/people/:id/reset-password', async (request): Promise<TemporaryPassword> => {
    const id = idParam(request.params);
    const reset = await resetPassword(db, { id });
    if (!reset) throw new AppError(404, 'not_found');
    // Someone locked out by wrong guesses can use the temporary password at once.
    signInLimits.clearFailuresOf(reset.username);
    return { temporaryPassword: reset.password };
  });

  app.patch('/people/:id', async (request, reply) => {
    const id = idParam(request.params);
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
