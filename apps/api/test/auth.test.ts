import { createHash, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { people, signIns } from '../src/db/schema';
import { hashPassword } from '../src/auth/passwords';
import { requireAdmin, requirePerson } from '../src/http/auth';
import {
  COOKIE,
  TEST_PASSWORD,
  caller,
  cookieOf,
  createPerson,
  createTestApp,
  postSignIn,
  signIn,
  testConfig,
  type Caller,
} from './helpers';

const MINUTE = 60;
const DAY = 24 * 60 * 60;
const NEXT_PASSWORD = 'another long password';

/** Stand-ins for the routes later tasks add: they sit behind the two guards. */
function probeRoutes(app: FastifyInstance) {
  app.get('/api/probe', async (request) => ({ username: (await requirePerson(request)).username }));
  app.post('/api/probe', async (request) => ({ username: (await requirePerson(request)).username }));
  app.get('/api/probe-admin', async (request) => ({ username: (await requireAdmin(request)).username }));
}

async function tokenFor(app: FastifyInstance, username: string, password = TEST_PASSWORD) {
  const response = await postSignIn(app, username, password);
  expect(response.statusCode).toBe(200);
  return cookieOf(response)!.value;
}

/**
 * Sends a request while another transaction has changed the person (by default the password) and
 * not yet committed, then commits. The request has read the old row by then. It commits only once the
 * request is waiting for that row, or has answered without waiting, so nothing depends on timing.
 */
async function duringPersonChange(
  app: FastifyInstance,
  send: () => Promise<LightMyRequestResponse>,
  change?: Partial<typeof people.$inferInsert>,
) {
  const { db } = app.deps;
  let answered = false;
  let response!: Promise<LightMyRequestResponse>;
  await db.transaction(async (tx) => {
    await tx.update(people).set(change ?? { passwordHash: await hashPassword(NEXT_PASSWORD) });
    response = send().finally(() => (answered = true));
    while (!answered) {
      const [{ waiting }] = await db.execute<{ waiting: number }>(
        sql`select count(*)::int as waiting from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'`,
      );
      if (waiting > 0) break;
    }
  });
  return response;
}

describe('health', () => {
  it('answers without a sign-in', async () => {
    const { app } = await createTestApp();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });
});

describe('signing in', () => {
  it('returns the person and a cookie, and stores only the SHA-256 of its token', async () => {
    const { app, db, clock } = await createTestApp();
    const id = await createPerson(app, 'ana');
    const response = await postSignIn(app, '  ANA ');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ id, username: 'ana', language: 'en', isAdmin: false, mustChangePassword: false });
    const cookie = cookieOf(response)!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 180 * DAY });
    expect(cookie.domain).toBeUndefined();
    expect(Buffer.from(cookie.value, 'base64url')).toHaveLength(32);

    const rows = await db.select().from(signIns);
    expect(rows).toEqual([
      {
        tokenHash: createHash('sha256').update(cookie.value).digest('hex'),
        personId: id,
        expiresAt: new Date(clock.now().getTime() + 180 * DAY * 1000),
      },
    ]);
  });

  it('gives a wrong password and an unknown username the same answer', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana');
    for (const response of [
      await postSignIn(app, 'ana', 'not the password'),
      await postSignIn(app, 'nobody', TEST_PASSWORD),
      await postSignIn(app, 'no such name!\u0000', TEST_PASSWORD),
    ]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'wrong_credentials' });
      expect(response.cookies).toEqual([]);
    }
  });

  it('refuses a disabled person, and ends what they had', async () => {
    const { app, db, clock } = await createTestApp();
    await createPerson(app, 'ana');
    const ana = caller(app, await tokenFor(app, 'ana'));
    await db.update(people).set({ disabledAt: clock.now() });

    const response = await postSignIn(app, 'ana');
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'wrong_credentials' });
    expect((await ana('GET', '/api/me')).statusCode).toBe(401);
  });

  it('answers 400 to a body that is not a sign-in', async () => {
    const { app } = await createTestApp();
    for (const payload of [{}, { username: 'ana' }, { username: 'ana', password: 'x'.repeat(201) }]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        payload,
        headers: { origin: testConfig.webOrigin },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'validation' });
    }
  });
});

describe('failed sign-ins', () => {
  it('refuses the sixth attempt for a username within 15 minutes, then allows again', async () => {
    const { app, clock } = await createTestApp();
    await createPerson(app, 'ana');
    for (let i = 0; i < 5; i++) {
      expect((await postSignIn(app, 'ana', 'not the password', { ip: `10.0.1.${i}` })).statusCode).toBe(401);
    }
    clock.advance(5 * MINUTE);

    const sixth = await postSignIn(app, 'Ana', 'not the password');
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toEqual({ error: 'rate_limited', retryAfterSeconds: 10 * MINUTE });
    expect((await postSignIn(app, 'ana')).statusCode).toBe(429);

    clock.advance(10 * MINUTE);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
  });

  it('limits an unknown username the same way', async () => {
    const { app } = await createTestApp();
    for (let i = 0; i < 5; i++) expect((await postSignIn(app, 'nobody')).statusCode).toBe(401);
    expect((await postSignIn(app, 'nobody')).statusCode).toBe(429);
  });

  it('holds the limit when the attempts arrive together', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana');
    const responses = await Promise.all(Array.from({ length: 12 }, () => postSignIn(app, 'ana', 'not the password')));
    expect(responses.filter((r) => r.statusCode === 401)).toHaveLength(5);
    expect(responses.filter((r) => r.statusCode === 429)).toHaveLength(7);
  });

  it('forgets the failures of a username after a successful sign-in', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana');
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) expect((await postSignIn(app, 'ana', 'not the password')).statusCode).toBe(401);
      expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
    }
  });

  it('refuses an address after 20 failures, counting no successful sign-ins', async () => {
    const { app, clock } = await createTestApp();
    await createPerson(app, 'ana');
    for (let i = 0; i < 19; i++) expect((await postSignIn(app, `nobody${i}`)).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
    expect((await postSignIn(app, 'nobody19')).statusCode).toBe(401);

    const blocked = await postSignIn(app, 'ana');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'rate_limited', retryAfterSeconds: 15 * MINUTE });
    expect((await postSignIn(app, 'ana', TEST_PASSWORD, { ip: '10.0.0.2' })).statusCode).toBe(200);

    clock.advance(15 * MINUTE);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
  });
});

describe('origin', () => {
  it('refuses a change from another origin or from none', async () => {
    const { app, db } = await createTestApp();
    await createPerson(app, 'ana');
    const foreign = await postSignIn(app, 'ana', TEST_PASSWORD, { origin: 'https://evil.example' });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json()).toEqual({ error: 'forbidden' });
    expect(await db.select().from(signIns)).toEqual([]);

    const token = await tokenFor(app, 'ana');
    for (const headers of [{ origin: 'https://evil.example' }, {}] as Record<string, string>[]) {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/me',
        payload: { language: 'ro' },
        headers,
        cookies: { [COOKIE]: token },
      });
      expect(response.statusCode).toBe(403);
    }
    const read = await app.inject({ method: 'GET', url: '/api/me', cookies: { [COOKIE]: token } });
    expect(read.json().language).toBe('en');
  });
});

describe('a signed-in person', () => {
  it('reads and changes their language', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const changed = await ana('PATCH', '/api/me', { language: 'ro' });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().language).toBe('ro');
    expect((await ana('GET', '/api/me')).json().language).toBe('ro');
    expect((await ana('PATCH', '/api/me', { language: 'fr' })).statusCode).toBe(400);
    expect((await ana('PATCH', '/api/me', { language: 'en', isAdmin: true })).json().isAdmin).toBe(false);
  });

  it('is nobody without a valid cookie', async () => {
    const { app } = await createTestApp();
    for (const cookies of [{}, { [COOKIE]: 'made-up' }] as Record<string, string>[]) {
      const response = await app.inject({ method: 'GET', url: '/api/me', cookies });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'unauthenticated' });
    }
  });

  it('signs out of this sign-in only', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana');
    const phone = caller(app, await tokenFor(app, 'ana'));
    const laptop = caller(app, await tokenFor(app, 'ana'));

    const response = await phone('POST', '/api/auth/sign-out');
    expect(response.statusCode).toBe(204);
    expect(cookieOf(response)).toMatchObject({ value: '', path: '/', secure: true });
    expect((await phone('GET', '/api/me')).statusCode).toBe(401);
    expect((await laptop('GET', '/api/me')).statusCode).toBe(200);
  });

  it('stays signed in while active, without a write on every request', async () => {
    const { app, db, clock } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const expiry = async () => (await db.select().from(signIns))[0].expiresAt.getTime();
    const first = await expiry();

    clock.advance(60 * MINUTE);
    const soon = await ana('GET', '/api/me');
    expect(soon.cookies).toEqual([]);
    expect(await expiry()).toBe(first);

    clock.advance(100 * DAY);
    const later = await ana('GET', '/api/me');
    expect(cookieOf(later)).toMatchObject({ maxAge: 180 * DAY, secure: true, httpOnly: true });
    expect(await expiry()).toBe(clock.now().getTime() + 180 * DAY * 1000);

    clock.advance(100 * DAY);
    expect((await ana('GET', '/api/me')).statusCode).toBe(200);
    clock.advance(180 * DAY);
    expect((await ana('GET', '/api/me')).statusCode).toBe(401);
  });

  it('does not get the cookie back when signing out is also the use that extends it', async () => {
    const { app, clock } = await createTestApp();
    const ana = await signIn(app, 'ana');
    clock.advance(2 * DAY);
    const response = await ana('POST', '/api/auth/sign-out');
    expect(response.cookies.map((c) => c.value)).toEqual(['']);
  });
});

describe('changing the password', () => {
  it('ends every other sign-in of that person and nobody else', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana');
    const phone = caller(app, await tokenFor(app, 'ana'));
    const laptop = caller(app, await tokenFor(app, 'ana'));
    const bob = await signIn(app, 'bob');

    const response = await phone('POST', '/api/me/password', { current: TEST_PASSWORD, next: NEXT_PASSWORD });
    expect(response.statusCode).toBe(204);
    expect((await phone('GET', '/api/me')).statusCode).toBe(200);
    expect((await laptop('GET', '/api/me')).statusCode).toBe(401);
    expect((await bob('GET', '/api/me')).statusCode).toBe(200);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana', NEXT_PASSWORD)).statusCode).toBe(200);
  });

  it('needs the current password and a different one of 10 to 200 characters', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const wrong = await ana('POST', '/api/me/password', { current: 'not the password', next: NEXT_PASSWORD });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toEqual({ error: 'wrong_credentials' });
    for (const next of ['x'.repeat(9), 'x'.repeat(201), TEST_PASSWORD]) {
      const response = await ana('POST', '/api/me/password', { current: TEST_PASSWORD, next });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'validation' });
    }
    expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
  });
});

describe('a password change at the same moment', () => {
  it('leaves no sign-in behind for the old password', async () => {
    const { app, db } = await createTestApp();
    await createPerson(app, 'ana');
    const response = await duringPersonChange(app, () => postSignIn(app, 'ana'));
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'wrong_credentials' });
    expect(response.cookies).toEqual([]);
    expect(await db.select().from(signIns)).toEqual([]);
  });

  it('refuses a second change that was checked against the old password', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const response = await duringPersonChange(app, () =>
      ana('POST', '/api/me/password', { current: TEST_PASSWORD, next: 'a third long password' }),
    );
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'wrong_credentials' });
    expect((await ana('GET', '/api/me')).statusCode).toBe(200);
    expect((await postSignIn(app, 'ana', NEXT_PASSWORD)).statusCode).toBe(200);
    expect((await postSignIn(app, 'ana', 'a third long password')).statusCode).toBe(401);
  });
});

describe('a person disabled at the same moment', () => {
  it('gets no sign-in', async () => {
    const { app, db, clock } = await createTestApp();
    await createPerson(app, 'ana');
    const response = await duringPersonChange(app, () => postSignIn(app, 'ana'), { disabledAt: clock.now() });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'wrong_credentials' });
    expect(await db.select().from(signIns)).toEqual([]);
  });

  it('does not get the password changed', async () => {
    const { app, db, clock } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const [before] = await db.select().from(people);
    const response = await duringPersonChange(
      app,
      () => ana('POST', '/api/me/password', { current: TEST_PASSWORD, next: NEXT_PASSWORD }),
      { disabledAt: clock.now() },
    );
    expect(response.statusCode).toBe(403);
    const [after] = await db.select().from(people);
    expect(after.passwordHash).toBe(before.passwordHash);
  });
});

describe('an oversized request', () => {
  afterEach(() => vi.restoreAllMocks());

  // Normalising is quadratic on long runs of mixed marks, so it must not start on an oversized one.
  const oversized = '\u0301'.repeat(600) + '\u0316'.repeat(600);

  it('has its password refused without being normalised, at sign-in and at a password change', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const spy = vi.spyOn(String.prototype, 'normalize');

    const attempts = [
      () => postSignIn(app, 'ana', oversized),
      () => ana('POST', '/api/me/password', { current: oversized, next: NEXT_PASSWORD }),
      () => ana('POST', '/api/me/password', { current: TEST_PASSWORD, next: oversized }),
    ];
    for (const attempt of attempts) {
      const response = await attempt();
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'validation' });
    }
    expect(spy.mock.contexts.filter((text) => String(text).length > 1000)).toHaveLength(0);
  });

  it('is refused outright when the body is over 64 KB', async () => {
    const { app } = await createTestApp();
    const response = await postSignIn(app, 'ana', 'x'.repeat(64 * 1024));
    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({ error: 'validation' });
  });
});

describe('guessing the current password', () => {
  const guess = (who: Caller, current = 'not the password') =>
    who('POST', '/api/me/password', { current, next: NEXT_PASSWORD });

  it('stops after five failures in 15 minutes, for that person only', async () => {
    const { app, clock } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const bob = await signIn(app, 'bob');
    for (let i = 0; i < 5; i++) expect((await guess(ana)).statusCode).toBe(403);
    clock.advance(5 * MINUTE);

    const sixth = await guess(ana, TEST_PASSWORD);
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toEqual({ error: 'rate_limited', retryAfterSeconds: 10 * MINUTE });
    expect((await guess(bob, TEST_PASSWORD)).statusCode).toBe(204);

    clock.advance(10 * MINUTE);
    expect((await guess(ana, TEST_PASSWORD)).statusCode).toBe(204);
  });

  it('forgets the failures after a successful change', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    for (let i = 0; i < 4; i++) expect((await guess(ana)).statusCode).toBe(403);
    expect((await guess(ana, TEST_PASSWORD)).statusCode).toBe(204);
    for (let i = 0; i < 5; i++) expect((await guess(ana)).statusCode).toBe(403);
    expect((await guess(ana)).statusCode).toBe(429);
  });

  it('is not blocked by failed sign-ins for the same username', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    for (let i = 0; i < 5; i++) await postSignIn(app, 'ana', 'not the password');
    expect((await postSignIn(app, 'ana')).statusCode).toBe(429);
    expect((await guess(ana, TEST_PASSWORD)).statusCode).toBe(204);
  });
});

describe('a password typed with accented letters', () => {
  const composed = '\u0103'; // ă as one code point
  const decomposed = 'a\u0306'; // the same letter as two

  it('works in either form, and its length is that of the composed one', async () => {
    const { app } = await createTestApp();
    const ana = await signIn(app, 'ana');
    const change = (current: string, next: string) => ana('POST', '/api/me/password', { current, next });

    expect((await change(TEST_PASSWORD, decomposed.repeat(9))).statusCode).toBe(400);
    expect((await change(TEST_PASSWORD, decomposed.repeat(201))).statusCode).toBe(400);
    expect((await change(TEST_PASSWORD, decomposed.repeat(200))).statusCode).toBe(204);
    expect((await postSignIn(app, 'ana', composed.repeat(200))).statusCode).toBe(200);
    expect((await postSignIn(app, 'ana', decomposed.repeat(200))).statusCode).toBe(200);
    // The same password in its other form is not a new one.
    expect((await change(decomposed.repeat(200), composed.repeat(200))).statusCode).toBe(400);
  });
});

describe('a password that must be changed', () => {
  it('closes every route but the three, until it is changed', async () => {
    const { app } = await createTestApp({ routes: probeRoutes });
    await createPerson(app, 'ana', { mustChangePassword: true, isAdmin: true });
    const ana = caller(app, await tokenFor(app, 'ana'));

    for (const [method, url] of [
      ['GET', '/api/probe'],
      ['POST', '/api/probe'],
      ['GET', '/api/probe-admin'],
    ] as const) {
      const response = await ana(method, url);
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: 'password_change_required' });
    }
    expect((await ana('GET', '/api/me')).json().mustChangePassword).toBe(true);
    expect((await ana('PATCH', '/api/me', { language: 'ro' })).statusCode).toBe(200);

    const changed = await ana('POST', '/api/me/password', { current: TEST_PASSWORD, next: NEXT_PASSWORD });
    expect(changed.statusCode).toBe(204);
    expect((await ana('GET', '/api/me')).json().mustChangePassword).toBe(false);
    expect((await ana('GET', '/api/probe')).statusCode).toBe(200);
    expect((await ana('GET', '/api/probe-admin')).statusCode).toBe(200);
  });

  it('still allows signing out', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana', { mustChangePassword: true });
    const ana = caller(app, await tokenFor(app, 'ana'));
    expect((await ana('POST', '/api/auth/sign-out')).statusCode).toBe(204);
  });
});

describe('admin routes', () => {
  it('do not exist for a signed-in person who is not an admin', async () => {
    const { app } = await createTestApp({ routes: probeRoutes });
    const bob = await signIn(app, 'bob');
    const response = await bob('GET', '/api/probe-admin');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
    expect((await app.inject({ method: 'GET', url: '/api/probe-admin' })).statusCode).toBe(401);
  });
});

describe('the log', () => {
  it('holds no password, token or hash, even when a query fails', async () => {
    const lines: string[] = [];
    const { app } = await createTestApp({
      logger: { level: 'trace', stream: { write: (line: string) => void lines.push(line) } },
      routes: (app) => {
        app.get('/api/probe-failure', async () => {
          // No such person: the database refuses, and the error carries the values of the query.
          await app.deps.db
            .insert(signIns)
            .values({ tokenHash: 'secret-token-hash', personId: randomUUID(), expiresAt: new Date() });
        });
      },
    });
    const ana = await signIn(app, 'ana');
    await ana('POST', '/api/me/password', { current: TEST_PASSWORD, next: NEXT_PASSWORD });
    const failed = await ana('GET', '/api/probe-failure');
    expect(failed.statusCode).toBe(500);
    expect(failed.json()).toEqual({ error: 'internal' });

    const [stored] = await app.deps.db.select().from(people).where(eq(people.username, 'ana'));
    const log = lines.join('');
    expect(log).toContain('sign_ins'); // the failure itself is still logged
    for (const secret of [TEST_PASSWORD, NEXT_PASSWORD, 'secret-token-hash', stored.passwordHash, COOKIE]) {
      expect(log).not.toContain(secret);
    }
  });
});
