import { eq, getTableName, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyServerOptions, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app';
import { hashPassword } from '../src/auth/passwords';
import type { Clock } from '../src/clock';
import type { Config } from '../src/config';
import { createDb, type Db } from '../src/db/client';
import { allTables, people } from '../src/db/schema';
import { testDatabaseUrl } from './database-url';

export class FakeClock implements Clock {
  constructor(private current = new Date('2026-12-23T10:00:00Z')) {}
  now(): Date {
    return new Date(this.current);
  }
  advance(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

export const testConfig: Config = {
  databaseUrl: testDatabaseUrl,
  webOrigin: 'http://localhost:5174',
  signInDays: 180,
  trustProxy: false,
  host: '127.0.0.1',
  port: 3001,
};

export const TEST_PASSWORD = 'correct horse battery';

export const COOKIE = '__Host-topgym';

const open: FastifyInstance[] = [];
// After each test, not each file: every app holds connections, and PostgreSQL allows 100.
afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

/** A fresh app on an emptied database. `routes` adds test-only routes before the app is ready. */
export async function createTestApp(
  options: {
    routes?: (app: FastifyInstance) => void;
    logger?: FastifyServerOptions['logger'];
    config?: Partial<Config>;
  } = {},
): Promise<{ app: FastifyInstance; db: Db; clock: FakeClock }> {
  const { db, close } = createDb(testDatabaseUrl);
  const names = allTables.map((table) => sql.identifier(getTableName(table)));
  await db.execute(sql`truncate table ${sql.join(names, sql`, `)} restart identity cascade`);
  const clock = new FakeClock();
  const app = buildApp({ db, clock, config: { ...testConfig, ...options.config }, logger: options.logger });
  open.push(app);
  app.addHook('onClose', async () => {
    await close();
  });
  options.routes?.(app);
  await app.ready();
  return { app, db, clock };
}

/** Inserts a person with `TEST_PASSWORD`; fails if the username exists. */
export async function createPerson(
  app: FastifyInstance,
  username: string,
  values: Partial<typeof people.$inferInsert> = {},
): Promise<string> {
  const [person] = await app.deps.db
    .insert(people)
    .values({ username, passwordHash: await hashPassword(TEST_PASSWORD), ...values })
    .returning({ id: people.id });
  return person.id;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type Caller = (
  method: Method,
  url: string,
  payload?: object,
  headers?: Record<string, string>,
) => Promise<LightMyRequestResponse>;

/** POST /api/auth/sign-in as the web app would send it. */
export function postSignIn(
  app: FastifyInstance,
  username: string,
  password = TEST_PASSWORD,
  options: { ip?: string; origin?: string } = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: '/api/auth/sign-in',
    payload: { username, password },
    headers: { origin: options.origin ?? testConfig.webOrigin },
    remoteAddress: options.ip ?? '10.0.0.1',
  });
}

/** Calls the API with the cookie of one sign-in. */
export function caller(app: FastifyInstance, token: string): Caller {
  return (method, url, payload, headers) =>
    app.inject({
      method,
      url,
      payload,
      headers: { origin: testConfig.webOrigin, ...headers },
      cookies: { [COOKIE]: token },
    });
}

export function cookieOf(response: LightMyRequestResponse) {
  return response.cookies.find((cookie) => cookie.name === COOKIE);
}

/** Signs in through the real route, creating the person first if the username is new. */
export async function signIn(app: FastifyInstance, username: string): Promise<Caller> {
  const [known] = await app.deps.db.select({ id: people.id }).from(people).where(eq(people.username, username));
  if (!known) await createPerson(app, username);
  const response = await postSignIn(app, username);
  const cookie = cookieOf(response);
  if (response.statusCode !== 200 || !cookie) throw new Error(`sign-in failed: ${response.statusCode} ${response.body}`);
  return caller(app, cookie.value);
}
