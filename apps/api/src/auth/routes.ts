import { changePasswordSchema, signInSchema, updateMeSchema, usernameSchema, type Person } from '@topgym/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { people } from '../db/schema';
import { COOKIE_OPTIONS, SIGN_IN_COOKIE, cookieMaxAge, requirePerson, requireSignIn } from '../http/auth';
import { AppError } from '../http/errors';
import { createRateLimiter } from '../http/rateLimiter';
import { hashPassword, verifyPassword } from './passwords';
import { createSignIn, endSignIn, endSignInsOf, personColumns } from './sessions';

const WINDOW_MS = 15 * 60 * 1000;
const FAILURES_PER_USERNAME = 5;
const FAILURES_PER_ADDRESS = 20;

/** Checked when there is no such person, so that answer takes as long as a wrong password. */
const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export function registerAuthRoutes(app: FastifyInstance): void {
  const { db, clock, config } = app.deps;
  const byUsername = createRateLimiter(clock, FAILURES_PER_USERNAME, WINDOW_MS);
  const byAddress = createRateLimiter(clock, FAILURES_PER_ADDRESS, WINDOW_MS);

  app.post('/api/auth/sign-in', async (request, reply): Promise<Person> => {
    const { username, password } = signInSchema.parse(request.body);

    // Each attempt is counted as a failure before the password is checked, so attempts sent
    // together cannot pass the limit; a successful one is taken back.
    let retryAfterSeconds = byAddress.hit(request.ip);
    if (!retryAfterSeconds) {
      retryAfterSeconds = byUsername.hit(username);
      if (retryAfterSeconds) byAddress.release(request.ip);
    }
    if (retryAfterSeconds) throw new AppError(429, 'rate_limited', { retryAfterSeconds });

    const [found] = usernameSchema.safeParse(username).success
      ? await db.select().from(people).where(eq(people.username, username))
      : [];
    const correct = await verifyPassword(password, found?.passwordHash ?? DUMMY_HASH);
    if (!found || !correct || found.disabledAt) throw new AppError(401, 'wrong_credentials');

    byUsername.clear(username);
    byAddress.release(request.ip);
    const token = await createSignIn({ db, clock, signInDays: config.signInDays }, found.id);
    reply.setCookie(SIGN_IN_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: cookieMaxAge(config.signInDays) });
    const { id, language, isAdmin, mustChangePassword } = found;
    return { id, username: found.username, language, isAdmin, mustChangePassword };
  });

  app.post('/api/auth/sign-out', async (request, reply) => {
    const { tokenHash } = await requireSignIn(request);
    await endSignIn(db, tokenHash);
    request.cookieToRefresh = undefined;
    return reply.clearCookie(SIGN_IN_COOKIE, COOKIE_OPTIONS).status(204).send();
  });

  app.get('/api/me', async (request): Promise<Person> => requirePerson(request));

  app.patch('/api/me', async (request): Promise<Person> => {
    const { id } = await requirePerson(request);
    const { language } = updateMeSchema.parse(request.body);
    const [updated] = await db.update(people).set({ language }).where(eq(people.id, id)).returning(personColumns);
    return updated;
  });

  app.post('/api/me/password', async (request, reply) => {
    const { person, tokenHash } = await requireSignIn(request);
    const { current, next } = changePasswordSchema.parse(request.body);
    const [{ passwordHash }] = await db
      .select({ passwordHash: people.passwordHash })
      .from(people)
      .where(eq(people.id, person.id));
    // 403, not 401: the sign-in is fine, and the web app must not treat this as signed out.
    if (!(await verifyPassword(current, passwordHash))) throw new AppError(403, 'wrong_credentials');

    const newHash = await hashPassword(next);
    await db.transaction(async (tx) => {
      await tx.update(people).set({ passwordHash: newHash, mustChangePassword: false }).where(eq(people.id, person.id));
      await endSignInsOf(tx, person.id, tokenHash);
    });
    return reply.status(204).send();
  });
}
