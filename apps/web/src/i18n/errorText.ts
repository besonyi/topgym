import type { ErrorCode } from '@topgym/shared';
import type { ParseKeys, TFunction } from 'i18next';
import { ApiError, NetworkError } from '../api';
import en from './en.json';

/** What a screen says instead of the usual text of a code, or when there was no answer. */
export type ErrorTexts = Partial<Record<ErrorCode | 'network', ParseKeys>>;

/** What to tell the person about anything a query or mutation failed with. */
export function errorText(t: TFunction, error: unknown, texts: ErrorTexts = {}): string {
  if (error instanceof NetworkError) return t(texts.network ?? 'errors.network');
  if (!(error instanceof ApiError)) return t('errors.internal');
  const { code, retryAfterSeconds = 60 } = error;
  const own = texts[code];
  if (own) return t(own);
  if (code === 'rate_limited') return t('errors.rate_limited', { count: Math.ceil(retryAfterSeconds / 60) });
  return code in en.errors ? t(`errors.${code}`) : t('errors.internal');
}
