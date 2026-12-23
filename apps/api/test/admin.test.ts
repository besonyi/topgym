import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { verifyPassword } from '../src/auth/passwords';
import { people, signIns } from '../src/db/schema';
import { testDatabaseUrl } from './database-url';
import {
  COOKIE,
  TEST_PASSWORD,
  caller,
  cookieOf,
  createPerson,
  createTestApp,
  postSignIn,
  testConfig,
  type Caller,
} from './helpers';

/** 16 characters, none of 0, O, 1, l or I. */
const TEMPORARY_PASSWORD = /^[a-km-zA-HJ-NP-Z2-9]{16}$/;

const NEW_PASSWORD = 'a password of my own';

async function callerFor(app: FastifyInstance, username: string, password = TEST_PASSWORD): Promise<Caller> {
  const response = await postSignIn(app, username, password);
  expect(response.statusCode).toBe(200);
  return caller(app, cookieOf(response)!.value);
}

/** An app with a signed-in admin `boss` and a signed-in person `ana`. */
async function setUp(options: Parameters<typeof createTestApp>[0] = {}) {
  const { app, db, clock } = await createTestApp(options);
  const bossId = await createPerson(app, 'boss', { isAdmin: true });
  const anaId = await createPerson(app, 'ana');
  const boss = await callerFor(app, 'boss');
  const ana = await callerFor(app, 'ana');
  return { app, db, clock, bossId, anaId, boss, ana };
}

const adminRoutes = (id: string) =>
  [
    ['GET', '/api/admin/people', undefined],
    ['POST', '/api/admin/people', { username: 'mallory' }],
    ['POST', `/api/admin/people/${id}/reset-password`, undefined],
    ['PATCH', `/api/admin/people/${id}`, { disabled: true }],
  ] as const;

const answer = (response: LightMyRequestResponse) => [response.statusCode, response.json()];

describe('admin routes for others', () => {
  it('do not exist for a signed-in person who is not an admin', async () => {
    const { app, db, bossId, ana } = await setUp();
    // Every new or reset person still has to change their password.
    await createPerson(app, 'nou', { mustChangePassword: true });
    const newcomer = await callerFor(app, 'nou');
    const before = await db.select().from(people).orderBy(people.username);

    for (const [method, url, payload] of adminRoutes(bossId)) {
      for (const [name, call] of Object.entries({ ana, newcomer })) {
        const response = await call(method, url, payload);
        expect(answer(response), `${name}: ${method} ${url}`).toEqual([404, { error: 'not_found' }]);
      }
    }
    expect(await db.select().from(people).orderBy(people.username)).toEqual(before);
    expect(await db.select().from(signIns)).toHaveLength(3);
  });

  it('do not show themselves through a body that cannot be read', async () => {
    const { app } = await setUp();
    const token = cookieOf(await postSignIn(app, 'ana'))!.value;
    const sendUnreadable = (cookies: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: '/api/admin/people',
        payload: '{not json',
        headers: { origin: testConfig.webOrigin, 'content-type': 'application/json' },
        cookies,
      });

    expect(answer(await sendUnreadable({ [COOKIE]: token }))).toEqual([404, { error: 'not_found' }]);
    expect(answer(await sendUnreadable({}))).toEqual([401, { error: 'unauthenticated' }]);
  });

  it('answer 401 without a sign-in', async () => {
    const { app, anaId } = await setUp();
    for (const [method, url, payload] of adminRoutes(anaId)) {
      const response = await app.inject({ method, url, payload, headers: { origin: testConfig.webOrigin } });
      expect(answer(response), `${method} ${url}`).toEqual([401, { error: 'unauthenticated' }]);
    }
  });
});

describe('listing people', () => {
  it('gives each account and nothing else about them', async () => {
    const { app, bossId, anaId, boss } = await setUp();
    const cId = await createPerson(app, 'cristi', { mustChangePassword: true, disabledAt: new Date() });

    const response = await boss('GET', '/api/admin/people');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({
      people: [
        { id: anaId, username: 'ana', disabled: false, mustChangePassword: false },
        { id: bossId, username: 'boss', disabled: false, mustChangePassword: false },
        { id: cId, username: 'cristi', disabled: true, mustChangePassword: true },
      ],
    });
  });
});

describe('creating a person', () => {
  it('returns a temporary password that signs them in and must be changed', async () => {
    const { app, db, boss } = await setUp();
    const response = await boss('POST', '/api/admin/people', { username: '  Dan ' });
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json())).toEqual(['temporaryPassword']);
    const { temporaryPassword } = response.json();
    expect(temporaryPassword).toMatch(TEMPORARY_PASSWORD);

    const [dan] = await db.select().from(people).where(eq(people.username, 'dan'));
    expect(dan).toMatchObject({ isAdmin: false, mustChangePassword: true, disabledAt: null });
    expect(JSON.stringify(dan)).not.toContain(temporaryPassword);
    expect(await verifyPassword(temporaryPassword, dan.passwordHash)).toBe(true);

    const signedIn = await postSignIn(app, 'dan', temporaryPassword);
    expect(signedIn.json()).toMatchObject({ username: 'dan', isAdmin: false, mustChangePassword: true });
    const newcomer = caller(app, cookieOf(signedIn)!.value);
    const changed = await newcomer('POST', '/api/me/password', { current: temporaryPassword, next: NEW_PASSWORD });
    expect(changed.statusCode).toBe(204);
    expect((await newcomer('GET', '/api/me')).json()).toMatchObject({ mustChangePassword: false });
  });

  it('refuses a taken username, however it is written, and leaves that account alone', async () => {
    const { app, boss } = await setUp();
    const response = await boss('POST', '/api/admin/people', { username: ' ANA ' });
    expect(answer(response)).toEqual([409, { error: 'username_taken' }]);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
  });

  it.each([{}, { username: 'ab' }, { username: 'has space' }, { username: 'x'.repeat(31) }])(
    'refuses %j',
    async (payload) => {
      const { db, boss } = await setUp();
      expect(answer(await boss('POST', '/api/admin/people', payload))).toEqual([400, { error: 'validation' }]);
      expect(await db.select().from(people)).toHaveLength(2);
    },
  );
});

describe('resetting a password', () => {
  it('ends their sign-ins and replaces the password with a temporary one that must be changed', async () => {
    const { app, anaId, boss, ana } = await setUp();
    const response = await boss('POST', `/api/admin/people/${anaId}/reset-password`);
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json())).toEqual(['temporaryPassword']);
    const { temporaryPassword } = response.json();
    expect(temporaryPassword).toMatch(TEMPORARY_PASSWORD);

    expect((await ana('GET', '/api/me')).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana', temporaryPassword)).json()).toMatchObject({ mustChangePassword: true });
    expect((await boss('GET', '/api/me')).statusCode).toBe(200);
  });

  it('lets someone who locked themselves out use the temporary password at once', async () => {
    const { app, anaId, boss } = await setUp();
    for (let i = 0; i < 5; i++) expect((await postSignIn(app, 'ana', 'a wrong guess')).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(429);

    const reset = await boss('POST', `/api/admin/people/${anaId}/reset-password`);

    expect((await postSignIn(app, 'ana', reset.json().temporaryPassword)).statusCode).toBe(200);
  });

  it('works on the admin themselves', async () => {
    const { app, bossId, boss } = await setUp();
    const response = await boss('POST', `/api/admin/people/${bossId}/reset-password`);
    expect(response.statusCode).toBe(200);
    expect((await boss('GET', '/api/me')).statusCode).toBe(401);
    const again = await postSignIn(app, 'boss', response.json().temporaryPassword);
    expect(again.json()).toMatchObject({ isAdmin: true, mustChangePassword: true });
  });
});

describe('disabling a person', () => {
  it('ends their sign-ins and keeps them out, and enabling brings none of them back', async () => {
    const { app, db, anaId, boss, ana } = await setUp();
    const disabled = await boss('PATCH', `/api/admin/people/${anaId}`, { disabled: true });
    expect(disabled.statusCode).toBe(204);
    expect(disabled.body).toBe('');
    expect(await db.select().from(signIns).where(eq(signIns.personId, anaId))).toEqual([]);
    expect((await ana('GET', '/api/me')).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(401);

    const enabled = await boss('PATCH', `/api/admin/people/${anaId}`, { disabled: false });
    expect(enabled.statusCode).toBe(204);
    expect((await ana('GET', '/api/me')).statusCode).toBe(401);
    expect((await postSignIn(app, 'ana')).statusCode).toBe(200);
    expect((await boss('GET', '/api/me')).statusCode).toBe(200);
  });

  it.each(['as it is', 'in upper case'])('is refused for the admin themselves, their id %s', async (form) => {
    const { bossId, boss } = await setUp();
    const id = form === 'as it is' ? bossId : bossId.toUpperCase();
    const response = await boss('PATCH', `/api/admin/people/${id}`, { disabled: true });
    expect(answer(response)).toEqual([409, { error: 'cannot_disable_self' }]);
    expect((await boss('GET', '/api/me')).statusCode).toBe(200);
  });

  it.each([{}, { disabled: 'yes' }])('refuses %j', async (payload) => {
    const { anaId, boss, ana } = await setUp();
    const response = await boss('PATCH', `/api/admin/people/${anaId}`, payload);
    expect(answer(response)).toEqual([400, { error: 'validation' }]);
    expect((await ana('GET', '/api/me')).statusCode).toBe(200);
  });
});

describe('a person who is not there', () => {
  it.each([randomUUID(), 'not-an-id'])('answers 404 for %s', async (id) => {
    const { boss } = await setUp();
    const reset = await boss('POST', `/api/admin/people/${id}/reset-password`);
    expect(answer(reset)).toEqual([404, { error: 'not_found' }]);
    const patched = await boss('PATCH', `/api/admin/people/${id}`, { disabled: true });
    expect(answer(patched)).toEqual([404, { error: 'not_found' }]);
  });
});

describe('the log', () => {
  it('never holds a temporary password or a hash', async () => {
    const lines: string[] = [];
    const { db, anaId, boss } = await setUp({
      logger: { level: 'trace', stream: { write: (line: string) => void lines.push(line) } },
    });
    const created = (await boss('POST', '/api/admin/people', { username: 'dan' })).json();
    const reset = (await boss('POST', `/api/admin/people/${anaId}/reset-password`)).json();
    const hashes = (await db.select().from(people)).map((person) => person.passwordHash);

    const log = lines.join('');
    expect(log).toContain('request completed');
    for (const secret of [created.temporaryPassword, reset.temporaryPassword, ...hashes]) {
      expect(log).not.toContain(secret);
    }
  });
});

const tsx = fileURLToPath(new URL('../node_modules/.bin/tsx', import.meta.url));

/** Runs a command of `src/admin` as on the server. */
function run(command: 'create-admin' | 'reset-password', args: string[], databaseUrl = testDatabaseUrl) {
  const script = fileURLToPath(new URL(`../src/admin/${command}.ts`, import.meta.url));
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(tsx, [script, ...args], { env: { ...process.env, DATABASE_URL: databaseUrl } }, (error, out, err) => {
      resolve({ code: error ? Number(error.code) : 0, stdout: out, stderr: err });
    });
  });
}

const printedPassword = (stdout: string) => /^Temporary password \(shown once\): (.+)$/m.exec(stdout)![1];

describe('create-admin', () => {
  it('makes an admin whose temporary password works and must be changed', async () => {
    const { app } = await createTestApp();
    const { code, stdout, stderr } = await run('create-admin', ['Boss']);
    expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    const temporaryPassword = printedPassword(stdout);
    expect(temporaryPassword).toMatch(TEMPORARY_PASSWORD);
    const signedIn = await postSignIn(app, 'boss', temporaryPassword);
    expect(signedIn.json()).toMatchObject({ username: 'boss', isAdmin: true, mustChangePassword: true });
  });

  it('refuses a username that exists and leaves that account as it was', async () => {
    const { app, db } = await createTestApp();
    await createPerson(app, 'ana');
    const before = await db.select().from(people);
    const { code, stdout, stderr } = await run('create-admin', ['ana']);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('The username "ana" is already taken. Nothing was changed.\n');
    expect(await db.select().from(people)).toEqual(before);
  });

  it.each([[[]], [['ab']], [['two', 'names']]])('refuses the arguments %j', async (args) => {
    const { db } = await createTestApp();
    const { code, stdout, stderr } = await run('create-admin', args);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('Usage: create-admin <username>');
    expect(await db.select().from(people)).toEqual([]);
  });

  it('reports a database failure without the values it was sending', async () => {
    const { code, stdout, stderr } = await run('create-admin', ['boss'], 'postgres://topgym:topgym@127.0.0.1:1/topgym_test');
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('ECONNREFUSED');
    expect(stderr).not.toContain('argon2');
  });
});

describe('reset-password', () => {
  it('gives the one account a temporary password that must be changed, and ends its sign-ins', async () => {
    const { app, boss, ana } = await setUp();
    const { code, stdout, stderr } = await run('reset-password', ['Boss']);
    expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    expect(printedPassword(stdout)).toMatch(TEMPORARY_PASSWORD);

    expect((await boss('GET', '/api/me')).statusCode).toBe(401);
    expect((await postSignIn(app, 'boss')).statusCode).toBe(401);
    expect((await postSignIn(app, 'boss', printedPassword(stdout))).json()).toMatchObject({
      isAdmin: true,
      mustChangePassword: true,
    });
    expect((await ana('GET', '/api/me')).statusCode).toBe(200);
  });

  it('says that an account is off, and leaves it off', async () => {
    const { app, db } = await createTestApp();
    await createPerson(app, 'ana', { disabledAt: new Date() });
    const { code, stdout } = await run('reset-password', ['ana']);
    expect(code).toBe(0);
    expect(stdout).toContain('The account is off');
    expect((await db.select().from(people))[0].disabledAt).not.toBeNull();
  });

  it('changes nothing for a username that does not exist', async () => {
    const { app, db } = await createTestApp();
    await createPerson(app, 'ana');
    const before = await db.select().from(people);
    const { code, stdout, stderr } = await run('reset-password', ['anna']);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('There is no account "anna". Nothing was changed.\n');
    expect(await db.select().from(people)).toEqual(before);
  });

  it('needs exactly one username', async () => {
    const { code, stderr } = await run('reset-password', []);
    expect(code).toBe(1);
    expect(stderr).toContain('Usage: reset-password <username>');
  });
});

describe('the createPerson test helper', () => {
  it('fails on a username that exists instead of ignoring the values', async () => {
    const { app } = await createTestApp();
    await createPerson(app, 'ana');
    await expect(createPerson(app, 'ana', { isAdmin: true })).rejects.toThrow();
  });
});
