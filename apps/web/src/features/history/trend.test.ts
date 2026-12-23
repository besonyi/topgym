import type { ExerciseHistoryEntry, SetView } from '@topgym/shared';
import { ASSISTED_DIP, doneSet, exercise, PULL_UP } from '../../test/fixtures';
import { axisOf, trendOf } from './trend';

const BENCH = exercise('bench', 'Bench press');
const PLANK = exercise('plank', 'Plank', { measure: 'duration', takesAddedWeight: true });

/** Newest first, as the API gives them: the last one listed is the oldest. */
const entries = (...sets: SetView[][]): ExerciseHistoryEntry[] =>
  sets.map((all, at) => ({
    workoutId: `w-${at}`,
    finishedAt: `2026-12-${String(20 - at).padStart(2, '0')}T18:00:00.000Z`,
    sets: all,
  }));
const held = (seconds: number, weightG: number | null = null) => doneSet('held', 0, weightG, { reps: null, seconds });
const valuesOf = ({ points }: ReturnType<typeof trendOf>) => points.map(({ value }) => value);

describe('trendOf', () => {
  it('takes the heaviest set of each workout, oldest first', () => {
    const trend = trendOf(entries([doneSet('c', 5, 65_000)], [doneSet('a', 8, 60_000), doneSet('b', 3, 62_500)]), BENCH);
    expect(trend.kind).toBe('weight');
    expect(trend.points).toEqual([
      { finishedAt: '2026-12-19T18:00:00.000Z', value: 62_500 },
      { finishedAt: '2026-12-20T18:00:00.000Z', value: 65_000 },
    ]);
    expect(trend.best).toBe(65_000);
  });

  it('takes the set with the least help, where less is better', () => {
    const trend = trendOf(
      entries([doneSet('d', 8, 30_000)], [doneSet('a', 8, 20_000), doneSet('b', 8, 25_000)], [doneSet('c', 8, 40_000)]),
      ASSISTED_DIP,
    );
    expect(trend.kind).toBe('help');
    expect(valuesOf(trend)).toEqual([40_000, 20_000, 30_000]);
    expect(trend.best).toBe(20_000);
  });

  it('takes the most reps or the longest hold when there is no weight', () => {
    expect(trendOf(entries([doneSet('a', 8, null), doneSet('b', 11, null)]), PULL_UP)).toMatchObject({ kind: 'reps', best: 11 });
    expect(trendOf(entries([held(45), held(60)]), PLANK)).toMatchObject({ kind: 'seconds', best: 60 });
    expect(trendOf(entries([doneSet('a', 8, 0)]), BENCH)).toMatchObject({ kind: 'reps', best: 8 });
  });

  it('counts no added weight as 0 kg once any workout has some', () => {
    const trend = trendOf(entries([doneSet('a', 5, 5_000)], [doneSet('b', 12, null)]), PULL_UP);
    expect(trend.kind).toBe('added');
    expect(valuesOf(trend)).toEqual([0, 5_000]);
    expect(trendOf(entries([held(30, 10_000)], [held(60)]), PLANK).kind).toBe('added');
  });

  it('has nothing to show without workouts', () => {
    expect(trendOf([], BENCH).points).toEqual([]);
  });
});

describe('axisOf', () => {
  it.each([
    [60_000, 82_500, [60_000, 70_000, 80_000, 90_000]],
    [40_000, 42_500, [40_000, 41_000, 42_000, 43_000]],
    [8, 12, [8, 10, 12]],
    [0, 5_000, [0, 2_000, 4_000, 6_000]],
    [8, 9, [8, 9]],
  ])('from %i to %i has round numbers around them', (min, max, ticks) => {
    expect(axisOf(min, max)).toEqual(ticks);
  });

  it.each([60_000, 45, 1, 0])('has room on both sides when all are %i, but never below 0', (value) => {
    const ticks = axisOf(value, value);
    expect(ticks[0]).toBeGreaterThanOrEqual(0);
    expect(ticks[0]).toBeLessThanOrEqual(value);
    expect(ticks.at(-1)).toBeGreaterThan(value);
    expect(ticks.length).toBeLessThanOrEqual(5);
  });

  it('never has more than five numbers, whole ones, in order', () => {
    for (let min = 0; min < 400; min += 7) {
      for (let span = 0; span < 900; span += 13) {
        const ticks = axisOf(min, min + span);
        expect(ticks.length).toBeLessThanOrEqual(5);
        expect(ticks.every((tick, at) => Number.isInteger(tick) && (at === 0 || tick > ticks[at - 1]))).toBe(true);
        expect(ticks[0]).toBeLessThanOrEqual(min);
        expect(ticks.at(-1)).toBeGreaterThanOrEqual(min + span);
      }
    }
  });
});
