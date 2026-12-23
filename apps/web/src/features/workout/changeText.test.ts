import { applyResult, type SetResult, type TargetChange, type TargetState, type TargetValues } from '@topgym/shared';
import type { ExerciseSummary, SetRule } from '@topgym/shared';
import { ASSISTED_DIP, exercise, PULL_UP, reps, workout, workoutBlock } from '../../test/fixtures';
import { describeChanges } from './changeText';

const BENCH = exercise('bench', 'Bench press');
const SQUAT = exercise('squat', 'Squat');
const PLANK = exercise('plank', 'Plank', { measure: 'duration', takesAddedWeight: true });
const PUSH_UPS = exercise('push-ups', 'Push-ups', { measure: 'bodyweight_reps' });
const ALL = [BENCH, SQUAT, PLANK, PUSH_UPS, PULL_UP, ASSISTED_DIP];
const EXERCISES = new Map(ALL.map((one) => [one.id, one]));

const hold = (sets: number, seconds: number, weightG: number | null = null): TargetValues => ({
  kind: 'hold',
  sets,
  seconds,
  weightG,
});

interface Done {
  /** Reps, or seconds of a hold; the same in every set. */
  count: number;
  weightG?: number | null;
  sets?: number;
  missCount?: number;
  stepG?: number;
  rule?: SetRule;
}

/** The change as the rules make it of a target and this many equal sets. */
function changeOf(
  { id, ...facts }: ExerciseSummary,
  values: TargetValues,
  { count, weightG = values.weightG, sets = values.sets, missCount = 0, stepG = 2500, rule = 'reps_then_weight' }: Done,
): TargetChange {
  const state: TargetState = { rule, stepG, values, missCount };
  const set: SetResult = {
    reps: values.kind === 'reps' ? count : null,
    seconds: values.kind === 'hold' ? count : null,
    weightG,
    warmUp: false,
  };
  const { outcome, dropped, next } = applyResult(state, Array.from({ length: sets }, () => set), facts);
  // As the API gives it: at a drop, the misses that led to it.
  const misses = dropped ? missCount + 1 : next.missCount;
  return { exerciseId: id, outcome, dropped, before: values, after: next.values, misses, rule };
}

const describeAll = (changes: TargetChange[], blocks = changes.map((one) => workoutBlock(one.exerciseId, one.before))) =>
  describeChanges({ workout: workout({ blocks }), changes }, EXERCISES);
/** The one sentence of a change, or null when it is only named as unchanged. */
const sentence = (...args: Parameters<typeof changeOf>) => describeAll([changeOf(...args)]).sentences[0]?.text ?? null;

describe('after a hit', () => {
  it.each<[string, ExerciseSummary, TargetValues, Done]>([
    ['Bench press went up to 62.5 kg', BENCH, reps(3, 8, 12, 60_000), { count: 12 }],
    // Heavier than asked: the next target builds on that.
    ['Bench press went up to 67.5 kg', BENCH, reps(3, 8, 12, 60_000), { count: 12, weightG: 65_000 }],
    ['Push-ups went up to 3 × 9–13', PUSH_UPS, reps(3, 8, 12, null), { count: 12 }],
    ['Pull-Up went up to +2.5 kg', PULL_UP, reps(3, 8, 12, null), { count: 12 }],
    ['Pull-Up went up to +7.5 kg', PULL_UP, reps(3, 8, 12, 5_000), { count: 12 }],
    // Progress by reps only, with a weight that stays, or with one that is new.
    ['Pull-Up went up to 3 × 9–13', PULL_UP, reps(3, 8, 12, 5_000), { count: 12, stepG: 0 }],
    ['Pull-Up went up to 3 × 9–13 with +5 kg', PULL_UP, reps(3, 8, 12, null), { count: 12, weightG: 5_000, stepG: 0 }],
    ['Plank went up to 50 s', PLANK, hold(3, 45), { count: 45 }],
    ['Plank went up to 50 s with +10 kg', PLANK, hold(3, 45), { count: 45, weightG: 10_000 }],
    ['Assisted Dip Machine went down to 27.5 kg of help', ASSISTED_DIP, reps(3, 8, 12, 30_000), { count: 12 }],
    ['Assisted Dip Machine went down to 0 kg of help', ASSISTED_DIP, reps(3, 8, 12, 2_500), { count: 12 }],
    ['Assisted Dip Machine went up to 3 × 9–13', ASSISTED_DIP, reps(3, 8, 12, 0), { count: 12 }],
    [
      'Assisted Dip Machine went up to 3 × 9–13 with 0 kg of help',
      ASSISTED_DIP,
      reps(3, 8, 12, 10_000),
      { count: 12, weightG: 0 },
    ],
  ])('says "%s"', (text, exercise, before, done) => {
    expect(sentence(exercise, before, done)).toBe(text);
    expect(describeAll([changeOf(exercise, before, done)]).sentences[0].isHit).toBe(true);
  });
});

describe('the first weight', () => {
  it.each<[string, ExerciseSummary, Done]>([
    ['Bench press started at 62.5 kg', BENCH, { count: 12, weightG: 60_000 }],
    ['Bench press started at 60 kg', BENCH, { count: 10, weightG: 60_000 }],
    ['Bench press started at 60 kg, 1 miss', BENCH, { count: 5, weightG: 60_000 }],
    ['Bench press started at 0 kg', BENCH, { count: 10, weightG: 0 }],
    ['Assisted Dip Machine started at 30 kg of help', ASSISTED_DIP, { count: 10, weightG: 30_000 }],
    ['Assisted Dip Machine started at 3 × 9–13 with 0 kg of help', ASSISTED_DIP, { count: 12, weightG: 0 }],
  ])('says "%s"', (text, exercise, done) => {
    expect(sentence(exercise, reps(3, 8, 12, null), done)).toBe(text);
  });
});

describe('inside the range', () => {
  it('has a sentence only when the target changed', () => {
    expect(sentence(BENCH, reps(3, 8, 12, 60_000), { count: 10, weightG: 65_000 })).toBe('Bench press went up to 65 kg');
    expect(sentence(ASSISTED_DIP, reps(3, 8, 12, 30_000), { count: 10, weightG: 25_000 })).toBe(
      'Assisted Dip Machine went down to 25 kg of help',
    );
    const unchanged = describeAll([changeOf(BENCH, reps(3, 8, 12, 60_000), { count: 10, missCount: 2 })]);
    expect(unchanged).toEqual({ sentences: [], unchanged: ['Bench press'] });
  });
});

describe('after a miss', () => {
  it.each<[string, ExerciseSummary, TargetValues, Done]>([
    ['Squat stayed at 100 kg, 2 misses', SQUAT, reps(5, 5, 5, 100_000), { count: 4, missCount: 1 }],
    ['Squat stayed at 100 kg, 1 miss', SQUAT, reps(5, 5, 5, 100_000), { count: 5, weightG: 90_000 }],
    ['Push-ups stayed at 3 × 8–12, 1 miss', PUSH_UPS, reps(3, 8, 12, null), { count: 7 }],
    ['Pull-Up stayed at +5 kg, 1 miss', PULL_UP, reps(3, 8, 12, 5_000), { count: 7 }],
    ['Plank stayed at 45 s, 1 miss', PLANK, hold(3, 45), { count: 40 }],
    ['Plank stayed at 45 s with +10 kg, 1 miss', PLANK, hold(3, 45, 10_000), { count: 40 }],
    ['Assisted Dip Machine stayed at 30 kg of help, 1 miss', ASSISTED_DIP, reps(3, 8, 12, 30_000), { count: 7 }],
    ['Assisted Dip Machine stayed at 3 × 8–12, 1 miss', ASSISTED_DIP, reps(3, 8, 12, 0), { count: 7 }],
    // It cannot get any easier, so it does not drop.
    ['Push-ups stayed at 3 × 1, 3 misses', PUSH_UPS, reps(3, 1, 1, null), { count: 0, missCount: 2 }],
  ])('says "%s"', (text, exercise, before, done) => {
    expect(sentence(exercise, before, done)).toBe(text);
    expect(describeAll([changeOf(exercise, before, done)]).sentences[0].isHit).toBe(false);
  });
});

describe('after three misses', () => {
  it.each<[string, ExerciseSummary, TargetValues, number]>([
    ['Squat dropped to 90 kg after 3 misses', SQUAT, reps(5, 5, 5, 100_000), 4],
    ['Push-ups dropped to 3 × 7–10 after 3 misses', PUSH_UPS, reps(3, 8, 12, null), 7],
    ['Pull-Up dropped to +7.5 kg after 3 misses', PULL_UP, reps(3, 8, 12, 10_000), 7],
    ['Pull-Up dropped to no added weight after 3 misses', PULL_UP, reps(3, 8, 12, 2_500), 7],
    ['Plank dropped to 40 s after 3 misses', PLANK, hold(3, 45), 30],
    ['Plank dropped to no added weight after 3 misses', PLANK, hold(3, 45, 2_500), 30],
    ['Assisted Dip Machine went up to 35 kg of help after 3 misses', ASSISTED_DIP, reps(3, 8, 12, 30_000), 7],
    ['Assisted Dip Machine dropped to 3 × 7–10 after 3 misses', ASSISTED_DIP, reps(3, 8, 12, 0), 7],
  ])('says "%s"', (text, exercise, before, count) => {
    expect(sentence(exercise, before, { count, missCount: 2 })).toBe(text);
  });

  it('says how many there were when the target could not get easier before', () => {
    expect(sentence(PUSH_UPS, reps(3, 8, 12, null), { count: 7, missCount: 4 })).toBe(
      'Push-ups dropped to 3 × 7–10 after 5 misses',
    );
  });
});

describe('several exercises', () => {
  const hit = changeOf(BENCH, reps(3, 8, 12, 60_000), { count: 12 });
  const skipped = changeOf(SQUAT, reps(5, 5, 5, 100_000), { count: 5, sets: 0 });

  it('are told in order, with those that did not change by name', () => {
    const miss = changeOf(PLANK, hold(3, 45), { count: 30 });
    const swapped = workoutBlock('push-ups', null, { swapped: true });
    const blocks = [...[hit, skipped, miss].map((one) => workoutBlock(one.exerciseId, one.before)), swapped];
    const { sentences, unchanged } = describeAll([hit, skipped, miss], blocks);
    expect(sentences.map(({ text }) => text)).toEqual(['Bench press went up to 62.5 kg', 'Plank stayed at 45 s, 1 miss']);
    expect(unchanged).toEqual(['Squat', 'Push-ups']);
  });

  it('are told apart when one exercise has two targets', () => {
    const other = changeOf(BENCH, reps(1, 5, 5, 80_000), { count: 5, sets: 0 });
    const { sentences, unchanged } = describeAll([hit, other]);
    expect(sentences.map(({ text }) => text)).toEqual(['Bench press (3 × 8–12) went up to 62.5 kg']);
    expect(unchanged).toEqual(['Bench press (1 × 5)']);
  });

  it('are told apart by more when two targets of one exercise have the same numbers', () => {
    const namesOf = (...targets: [TargetValues, Done][]) =>
      describeAll(targets.map(([values, done]) => changeOf(BENCH, values, { ...done, sets: 0 }))).unchanged;
    const everyTime = { count: 5, rule: 'weight_every_time' } as const;
    expect(namesOf([reps(3, 5, 5, 60_000), { count: 5 }], [reps(3, 5, 5, 60_000), everyTime])).toEqual([
      'Bench press (3 × 5)',
      'Bench press (3 × 5, weight every time)',
    ]);
    // After some progress two with the same rule can meet.
    expect(namesOf([reps(3, 5, 5, 60_000), { count: 5 }], [reps(3, 5, 5, 70_000), { count: 5 }])).toEqual([
      'Bench press (3 × 5, 60 kg)',
      'Bench press (3 × 5, 70 kg)',
    ]);
    expect(
      namesOf([reps(3, 5, 5, 60_000), { count: 5 }], [reps(3, 5, 5, 70_000), { count: 5 }], [reps(3, 5, 5, 70_000), everyTime]),
    ).toEqual(['Bench press (3 × 5, 60 kg)', 'Bench press (3 × 5, 70 kg)', 'Bench press (3 × 5, 70 kg, weight every time)']);
  });

  it('are not both changed and unchanged when two places share a target', () => {
    const { unchanged } = describeAll([hit], [workoutBlock('bench', hit.before), workoutBlock('bench', hit.before, { id: 'again' })]);
    expect(unchanged).toEqual([]);
  });

  it('have nothing to tell in a one-off workout', () => {
    const oneOff = workout({ name: '', programId: null, blocks: [workoutBlock('bench', null)] });
    expect(describeChanges({ workout: oneOff, changes: [] }, EXERCISES)).toEqual({ sentences: [], unchanged: [] });
  });
});
