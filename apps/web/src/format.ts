import type { ExerciseFacts, SetView, TargetValues } from '@topgym/shared';
import i18n from './i18n';

/** Dates in English are written the European way; the friends live there. */
const locale = () => (i18n.language === 'en' ? 'en-GB' : i18n.language);

const kilograms = (weightG: number): string =>
  new Intl.NumberFormat(locale(), { maximumFractionDigits: 3, useGrouping: false }).format(weightG / 1000);

/** `62.5 kg`. Weights are whole grams everywhere else. */
export const formatWeight = (weightG: number): string => i18n.t('units.kg', { value: kilograms(weightG) });

/** Added weight has a plus, the help of a machine a minus. Null where there is none, or none was chosen yet. */
function signedWeight(
  weightG: number | null,
  { measure, weightIsAssistance }: ExerciseFacts,
  format = formatWeight,
): string | null {
  const sign = weightIsAssistance ? '−' : measure === 'weight_reps' ? '' : '+';
  if (weightG === null || (weightG === 0 && sign !== '')) return null;
  return sign + format(weightG);
}

const repsRange = (low: number, high: number) => (low === high ? String(low) : `${low}–${high}`);

/** What a target asks for: `3 × 8–12` or `3 × 45 s`, and its weight. */
export function formatTarget(values: TargetValues, facts: ExerciseFacts): { work: string; weight: string | null } {
  const each =
    values.kind === 'hold' ? i18n.t('units.seconds', { value: values.seconds }) : repsRange(values.repsLow, values.repsHigh);
  return { work: `${values.sets} × ${each}`, weight: signedWeight(values.weightG, facts) };
}

/** What a target asks for in each set: `62.5 kg × 8–12`, `8–12 reps` or `45 s`. */
export function formatGoal(values: TargetValues, facts: ExerciseFacts): string {
  if (values.kind === 'hold') return formatSet({ reps: null, seconds: values.seconds, weightG: values.weightG }, facts);
  const { repsLow, repsHigh, weightG } = values;
  if (repsLow === repsHigh) return formatSet({ reps: repsLow, seconds: null, weightG }, facts);
  const weight = signedWeight(weightG, facts);
  const range = repsRange(repsLow, repsHigh);
  return weight ? `${weight} × ${range}` : i18n.t('units.repsRange', { range });
}

/** A set as it was done: `62.5 kg × 9`, `+5 kg × 9`, `9 reps` or `45 s`; `short` leaves out the kg. */
export function formatSet(
  { reps, seconds, weightG }: Pick<SetView, 'reps' | 'seconds' | 'weightG'>,
  facts: ExerciseFacts,
  { short = false } = {},
): string {
  const weight = signedWeight(weightG, facts, short ? kilograms : formatWeight);
  if (seconds !== null) {
    const time = i18n.t('units.seconds', { value: seconds });
    return weight ? `${weight} × ${time}` : time;
  }
  return weight ? `${weight} × ${reps}` : i18n.t('units.reps', { count: reps ?? 0 });
}

/** `1:05` */
export const formatClock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** `18:05` */
export const formatTime = (iso: string): string =>
  new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/** `Mon 21 Dec` */
export const formatDay = (iso: string): string =>
  new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(iso))
    .replace(',', '');
