import { usernameSchema } from '@topgym/shared';
import { hashPassword, temporaryPassword } from '../auth/passwords';
import { loadConfig } from '../config';
import { createDb } from '../db/client';
import { people } from '../db/schema';
import { loggable } from '../http/errors';

/** Makes the first admin: `pnpm --filter api create-admin <username>`. Returns the exit code. */
async function createAdmin(args: string[]): Promise<number> {
  const username = usernameSchema.safeParse(args[0]);
  if (args.length !== 1 || !username.success) {
    console.error('Usage: create-admin <username>\nA username is 3 to 30 of: a-z 0-9 _ . -');
    return 1;
  }
  const { db, close } = createDb(loadConfig().databaseUrl);
  try {
    const password = temporaryPassword();
    const created = await db
      .insert(people)
      .values({
        username: username.data,
        passwordHash: await hashPassword(password),
        isAdmin: true,
        mustChangePassword: true,
      })
      .onConflictDoNothing({ target: people.username })
      .returning({ id: people.id });
    if (created.length === 0) {
      console.error(`The username "${username.data}" is already taken. Nothing was changed.`);
      return 1;
    }
    console.log(`Created the admin "${username.data}".\nTemporary password (shown once): ${password}`);
    return 0;
  } finally {
    await close();
  }
}

try {
  process.exitCode = await createAdmin(process.argv.slice(2));
} catch (error) {
  // Never the error itself: a failed query carries the password hash.
  console.error('create-admin failed:', loggable(error));
  process.exitCode = 1;
}
