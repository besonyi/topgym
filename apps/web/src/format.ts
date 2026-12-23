import type { ExerciseFacts, TargetValues } from '@topgym/shared';
import i18n from './i18n';

/** Dates in English are written the European way; the friends live there. */
const locale = () => (i18n.language === 'en' ? 'en-GB' : i18n.language);

/** `62.5 kg`. Weights are whole grams everywhere else. */
export function formatWeight(weightG: number): string {
  const kg = new Intl.NumberFormat(locale(), { maximumFractionDigits: 3, useGrouping: false });
  return i18n.t('units.kg', { value: kg.format(weightG / 1000) });
}

/**
 * What a target asks for: `3 × 8–12` or `3 × 45 s`, and its weight. Added weight has a plus, the
 * help of a machine a minus. No weight means none was chosen yet, or none is added.
 */
export function formatTarget(
  values: TargetValues,
  { measure, weightIsAssistance }: ExerciseFacts,
): { work: string; weight: string | null } {
  let each: string;
  if (values.kind === 'hold') each = i18n.t('units.seconds', { value: values.seconds });
  else if (values.repsLow === values.repsHigh) each = String(values.repsLow);
  else each = `${values.repsLow}–${values.repsHigh}`;

  const sign = weightIsAssistance ? '−' : measure === 'weight_reps' ? '' : '+';
  const none = values.weightG === null || (values.weightG === 0 && sign !== '');
  return {
    work: `${values.sets} × ${each}`,
    weight: none ? null : sign + formatWeight(values.weightG!),
  };
}

/** `18:05` */
export const formatTime = (iso: string): string =>
  new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/** `Mon 21 Dec` */
export const formatDay = (iso: string): string =>
  new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(iso))
    .replace(',', '');
