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

/** The locale of the phone, or that of the app's language when the phone has another one. */
const dateLocale = () =>
  navigator.languages.find((name) => name.split('-')[0] === i18n.language) ?? locale();

const DAY = { weekday: 'short', day: 'numeric', month: 'short' } as const;
/** The year only where it is another one than now. */
const yearOf = (...dates: Date[]) =>
  dates.some((date) => date.getFullYear() !== new Date().getFullYear()) ? ({ year: 'numeric' } as const) : {};

/** Without the comma that some locales put after the weekday. */
const joined = (parts: Pick<Intl.DateTimeFormatPart, 'type' | 'value'>[]): string =>
  parts.map(({ value }, at) => (parts[at - 1]?.type === 'weekday' ? value.replace(',', '') : value)).join('');

/** `18:05` */
export const formatTime = (iso: string): string =>
  new Intl.DateTimeFormat(dateLocale(), { timeStyle: 'short' }).format(new Date(iso));

/** `Mon 21 Dec`, or `Tue 23 Dec 2025` */
export function formatDay(iso: string): string {
  const date = new Date(iso);
  return joined(new Intl.DateTimeFormat(dateLocale(), { ...DAY, ...yearOf(date) }).formatToParts(date));
}

/** `Mon 21 Dec, 18:05` */
export const formatMoment = (iso: string): string => `${formatDay(iso)}, ${formatTime(iso)}`;

/** `Mon 21 Dec, 17:05–18:00`; with both days when they differ. */
export function formatSpan(startIso: string, endIso: string): string {
  const [start, end] = [new Date(startIso), new Date(endIso)];
  const options = { ...DAY, ...yearOf(start, end), hour: 'numeric', minute: '2-digit' } as const;
  return joined(new Intl.DateTimeFormat(dateLocale(), options).formatRangeToParts(start, end));
}

/** `1 h 12 min`, in whole minutes that have passed. */
export function formatDuration(startIso: string, endIso: string): string {
  const minutes = Math.floor((Date.parse(endIso) - Date.parse(startIso)) / 60_000);
  if (minutes < 1) return i18n.t('units.underMinute');
  const parts = [
    minutes >= 60 && i18n.t('units.hours', { value: Math.floor(minutes / 60) }),
    minutes % 60 > 0 && i18n.t('units.minutes', { value: minutes % 60 }),
  ];
  return parts.filter(Boolean).join(' ');
}
