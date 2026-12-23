import { resetPassword } from './accounts';
import { runAccountCommand } from './command';

/** For an admin who lost their password: `pnpm --filter api reset-password <username>`. */
await runAccountCommand('reset-password', async (db, username) => {
  const reset = await resetPassword(db, { username });
  if (!reset) return { ok: false, text: `There is no account "${username}". Nothing was changed.` };
  const lines = [
    `Reset the password of "${username}" and signed them out everywhere.`,
    `Temporary password (shown once): ${reset.password}`,
  ];
  if (reset.disabled) lines.push('The account is off: an admin has to turn it on in People before anyone can sign in.');
  return { ok: true, text: lines.join('\n') };
});
