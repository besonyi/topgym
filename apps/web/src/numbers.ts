import i18n from './i18n';

/** What was typed as a number, with a comma or a dot; null if it is none. Never negative. */
export function parseNumber(text: string): number | null {
  const typed = text.trim().replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(typed) ? Number(typed) : null;
}

/** Typed kilograms as whole grams. */
export function parseGrams(text: string): number | null {
  const kg = parseNumber(text);
  return kg === null ? null : Math.round(kg * 1000);
}

/** A number as it stands in a field, with the comma or dot of the language. */
export const numberText = (value: number): string =>
  new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 3, useGrouping: false }).format(value);

/** Grams as kilograms in a field; empty without a weight. */
export const gramsText = (grams: number | null): string => (grams === null ? '' : numberText(grams / 1000));

export interface Steps {
  /** What a tap on minus or plus changes; in the unit that is typed, like the limits. */
  step: number;
  min: number;
  max: number;
}

/** The text of a field after a tap on plus (1) or minus (-1). */
export function stepped(text: string, direction: 1 | -1, { step, min, max }: Steps): string {
  const value = parseNumber(text);
  if (value === null) return direction === 1 ? numberText(min || step) : text;
  const next = value + direction * step;
  if (direction === 1) return value >= max ? text : numberText(Math.min(max, next));
  return value <= min ? text : numberText(Math.max(min, Math.min(max, next)));
}
