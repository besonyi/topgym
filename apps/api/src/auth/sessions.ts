import { createHash, randomBytes } from 'node:crypto';
import type { Person } from '@topgym/shared';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import type { Clock } from '../clock';
import type { Db } from '../db/client';
import { people, signIns } from '../db/schema';

const DAY_MS = 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The columns of a person that may leave the API; the password hash is not one of them. */
export const personColumns = {
  id: people.id,
  username: people.username,
  language: people.language,
  isAdmin: people.isAdmin,
  mustChangePassword: people.mustChangePassword,
};

interface SignInDeps {
  db: Db;
  clock: Clock;
  signInDays: number;
}

const expiryFrom = (now: Date, days: number) => new Date(now.getTime() + days * DAY_MS);

/** Starts a sign-in and returns the token for the cookie. */
export async function createSignIn(
  { db, clock, signInDays }: Omit<SignInDeps, 'db'> & { db: Pick<Db, 'insert'> },
  personId: string,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.insert(signIns).values({
    tokenHash: hashToken(token),
    personId,
    expiresAt: expiryFrom(clock.now(), signInDays),
  });
  return token;
}

export interface FoundSignIn {
  person: Person;
  tokenHash: string;
  /** True when this call pushed the expiry forward. */
  extended: boolean;
}

/**
 * Finds the live sign-in of a token, unless its person is disabled. It is extended once a day
 * of its life has been used, so an active person stays signed in with at most one write a day.
 */
export async function findSignIn({ db, clock, signInDays }: SignInDeps, token: string): Promise<FoundSignIn | null> {
  const now = clock.now();
  const tokenHash = hashToken(token);
  const [row] = await db
    .select({ person: personColumns, expiresAt: signIns.expiresAt })
    .from(signIns)
    .innerJoin(people, eq(people.id, signIns.personId))
    .where(and(eq(signIns.tokenHash, tokenHash), gt(signIns.expiresAt, now), isNull(people.disabledAt)));
  if (!row) return null;

  const expiresAt = expiryFrom(now, signInDays);
  const extended = expiresAt.getTime() - row.expiresAt.getTime() >= DAY_MS;
  if (extended) await db.update(signIns).set({ expiresAt }).where(eq(signIns.tokenHash, tokenHash));
  return { person: row.person, tokenHash, extended };
}

export async function endSignIn(db: Db, tokenHash: string): Promise<void> {
  await db.delete(signIns).where(eq(signIns.tokenHash, tokenHash));
}

/** Ends all sign-ins of a person, except the one to keep, when given. */
export async function endSignInsOf(db: Pick<Db, 'delete'>, personId: string, keepTokenHash?: string): Promise<void> {
  await db
    .delete(signIns)
    .where(and(eq(signIns.personId, personId), keepTokenHash ? ne(signIns.tokenHash, keepTokenHash) : undefined));
}
