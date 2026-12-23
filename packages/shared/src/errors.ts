/** Every `error` value the API answers with. */
export const ERROR_CODES = [
  'validation',
  'unauthenticated',
  'wrong_credentials',
  'password_change_required',
  'forbidden',
  'not_found',
  'username_taken',
  'cannot_disable_self',
  'duplicate_block',
  'measure_mismatch',
  'program_changed',
  'program_finished',
  'program_not_active',
  'rate_limited',
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorBody {
  error: ErrorCode;
  /** With `rate_limited`: seconds until the next attempt is allowed. */
  retryAfterSeconds?: number;
}
