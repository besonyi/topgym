import { SET_LIMITS } from '@topgym/shared';
import { parseGrams } from '../../numbers';

/** Typed kilograms, with a comma or a dot, as whole grams; null if that is no weight a set can have. */
export function parseWeight(text: string): number | null {
  const grams = parseGrams(text);
  return grams === null || grams > SET_LIMITS.weightG.max ? null : grams;
}
