import { ADMIN } from './own-servers';

function fromEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`With E2E_BASE_URL, ${name} has to be set, too`);
  return value;
}

/** An admin who has chosen their password. */
export const admin = process.env.E2E_BASE_URL
  ? { username: fromEnvironment('E2E_ADMIN'), password: fromEnvironment('E2E_ADMIN_PASSWORD') }
  : ADMIN;
