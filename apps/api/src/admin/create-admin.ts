import { createAccount } from './accounts';
import { runAccountCommand } from './command';

/** Makes the first admin: `pnpm --filter api create-admin <username>`. */
await runAccountCommand('create-admin', async (db, username) => {
  const password = await createAccount(db, { username, isAdmin: true });
  if (password === null) {
    return { ok: false, text: `The username "${username}" is already taken. Nothing was changed.` };
  }
  return { ok: true, text: `Created the admin "${username}".\nTemporary password (shown once): ${password}` };
});
