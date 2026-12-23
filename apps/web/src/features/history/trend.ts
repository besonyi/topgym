import type { ExerciseHistoryEntry, ExerciseSummary, SetView } from '@topgym/shared';

/** What is compared from workout to workout. */
type TrendKind = 'weight' | 'added' | 'help' | 'reps' | 'seconds';

interface TrendPoint {
  finishedAt: string;
  /** Grams, reps or seconds. */
  value: number;
}

export interface Trend {
  kind: TrendKind;
  /** One for each workout, oldest first. */
  points: TrendPoint[];
  /** The highest value, or the least help; undefined without workouts. */
  best?: number;
}

/** The best set of each workout: by weight, or by reps or seconds as long as none ever had a weight. */
export function trendOf(entries: ExerciseHistoryEntry[], exercise: ExerciseSummary): Trend {
  const { measure, weightIsAssistance } = exercise;
  const isWeighted = entries.some(({ sets }) => sets.some(({ weightG }) => (weightG ?? 0) > 0));
  let kind: TrendKind = measure === 'duration' ? 'seconds' : 'reps';
  if (isWeighted) kind = weightIsAssistance ? 'help' : measure === 'weight_reps' ? 'weight' : 'added';

  const valueOf = ({ reps, seconds, weightG }: SetView): number =>
    (kind === 'reps' ? reps : kind === 'seconds' ? seconds : weightG) ?? 0;
  // Not Math.max(...values): a history has no limit, the arguments of a function do.
  const bestOf = (values: number[]) =>
    values.reduce((best, value) => (kind === 'help' ? Math.min(best, value) : Math.max(best, value)));

  const points = entries
    .map(({ finishedAt, sets }) => ({ finishedAt, value: bestOf(sets.map(valueOf)) }))
    .reverse();
  return { kind, points, best: points.length > 0 ? bestOf(points.map(({ value }) => value)) : undefined };
}

/** The numbers beside the line, from below the lowest value to above the highest: three to five round ones. */
export function axisOf(min: number, max: number): number[] {
  // Where all values are the same, a tenth of them shows that the line is flat.
  const step = roundUp((max - min || max / 10) / 3);
  let first = Math.floor(min / step) * step;
  let last = Math.ceil(max / step) * step;
  if (min === max) {
    first = Math.max(0, first === min ? first - step : first);
    last = last === max ? last + step : last;
  }
  return Array.from({ length: Math.round((last - first) / step) + 1 }, (_, at) => first + at * step);
}

/** The next whole number of 1, 2, 2.5 or 5 with zeros. */
function roundUp(value: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return [1, 2, 2.5, 5, 10].map((digit) => digit * power).find((step) => step >= value && Number.isInteger(step))!;
}
