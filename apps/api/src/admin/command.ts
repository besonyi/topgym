import { usernameSchema } from '@topgym/shared';
import { loadConfig } from '../config';
import { createDb, type Db } from '../db/client';
import { loggable } from '../http/errors';

/** What a command did, or with `ok: false` why it did nothing. */
interface CommandResult {
  ok: boolean;
  text: string;
}

/** Runs a command that takes one username, and sets the exit code. */
export async function runAccountCommand(
  name: string,
  command: (db: Db, username: string) => Promise<CommandResult>,
): Promise<void> {
  const args = process.argv.slice(2);
  const username = usernameSchema.safeParse(args[0]);
  if (args.length !== 1 || !username.success) {
    console.error(`Usage: ${name} <username>\nA username is 3 to 30 of: a-z 0-9 _ . -`);
    process.exitCode = 1;
    return;
  }
  try {
    const { db, close } = createDb(loadConfig().databaseUrl);
    try {
      const { ok, text } = await command(db, username.data);
      if (ok) console.log(text);
      else console.error(text);
      process.exitCode = ok ? 0 : 1;
    } finally {
      await close();
    }
  } catch (error) {
    // Never the error itself: a failed query carries the password hash.
    console.error(`${name} failed:`, loggable(error));
    process.exitCode = 1;
  }
}
