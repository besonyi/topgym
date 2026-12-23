import { eq, type SQL } from 'drizzle-orm';
import { hashPassword, temporaryPassword } from '../auth/passwords';
import { endSignInsOf } from '../auth/sessions';
import type { Db } from '../db/client';
import { people } from '../db/schema';

/** Makes an account and returns its temporary password, or null when the username is taken. */
export async function createAccount(
  db: Db,
  account: { username: string; isAdmin?: boolean },
): Promise<string | null> {
  const password = temporaryPassword();
  const created = await db
    .insert(people)
    .values({ ...account, passwordHash: await hashPassword(password), mustChangePassword: true })
    .onConflictDoNothing({ target: people.username })
    .returning({ id: people.id });
  return created.length > 0 ? password : null;
}

export interface PasswordReset {
  username: string;
  password: string;
  /** The account is off, so nobody can sign in with the password until it is on again. */
  disabled: boolean;
}

/** Gives an account a temporary password and ends its sign-ins; null when there is no such account. */
export async function resetPassword(
  db: Db,
  account: { id: string } | { username: string },
): Promise<PasswordReset | null> {
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const isAccount: SQL = 'id' in account ? eq(people.id, account.id) : eq(people.username, account.username);
  return db.transaction(async (tx) => {
    // The row first, then the sign-ins: a sign-in in progress holds or waits for the row, so it
    // is either ended here or sees the new password.
    const [changed] = await tx
      .update(people)
      .set({ passwordHash, mustChangePassword: true })
      .where(isAccount)
      .returning({ id: people.id, username: people.username, disabledAt: people.disabledAt });
    if (!changed) return null;
    await endSignInsOf(tx, changed.id);
    return { username: changed.username, password, disabled: changed.disabledAt !== null };
  });
}
