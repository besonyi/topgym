import { applyResult, defaultStepG } from './index';
import type { ExerciseFacts, Outcome, SetResult, TargetState, TargetValues } from './index';

const barbell: ExerciseFacts = { measure: 'weight_reps', takesAddedWeight: false, weightIsAssistance: false };
const assisted: ExerciseFacts = { measure: 'weight_reps', takesAddedWeight: false, weightIsAssistance: true };
const pushUp: ExerciseFacts = { measure: 'bodyweight_reps', takesAddedWeight: false, weightIsAssistance: false };
const pullUp: ExerciseFacts = { measure: 'bodyweight_reps', takesAddedWeight: true, weightIsAssistance: false };
const plank: ExerciseFacts = { measure: 'duration', takesAddedWeight: false, weightIsAssistance: false };

// Weights are given in kg here and stored in grams.
const g = (kg: number | null) => (kg === null ? null : kg * 1000);

/** reps_then_weight, 3 × repsLow–repsHigh */
const range = (kg: number | null, repsLow = 8, repsHigh = 12, missCount = 0): TargetState => ({
  rule: 'reps_then_weight',
  stepG: 2500,
  values: { kind: 'reps', sets: 3, repsLow, repsHigh, weightG: g(kg) },
  missCount,
});
/** The same target with a step of 0: progress by reps only. */
const byReps = (state: TargetState): TargetState => ({ ...state, stepG: 0 });
/** weight_every_time, 5 × 5 */
const fives = (kg: number, missCount = 0): TargetState => ({
  rule: 'weight_every_time',
  stepG: 2500,
  values: { kind: 'reps', sets: 5, repsLow: 5, repsHigh: 5, weightG: g(kg) },
  missCount,
});
/** 3 × hold */
const holds = (seconds: number, missCount = 0, kg: number | null = null): TargetState => ({
  rule: 'reps_then_weight',
  stepG: 2500,
  values: { kind: 'hold', sets: 3, seconds, weightG: g(kg) },
  missCount,
});

/** Working sets of reps at one weight. */
const w = (kg: number | null, ...reps: number[]): SetResult[] =>
  reps.map((n) => ({ reps: n, seconds: null, weightG: g(kg), warmUp: false }));
/** Warm-up sets of reps at one weight. */
const warm = (kg: number, ...reps: number[]): SetResult[] => w(kg, ...reps).map((s) => ({ ...s, warmUp: true }));
/** Working holds at one weight. */
const h = (kg: number | null, ...seconds: number[]): SetResult[] =>
  seconds.map((s) => ({ reps: null, seconds: s, weightG: g(kg), warmUp: false }));

type Changes = { weightG?: number | null; repsLow?: number; repsHigh?: number; seconds?: number };
type Row = [
  name: string,
  facts: ExerciseFacts,
  start: TargetState,
  sets: SetResult[],
  outcome: Outcome,
  dropped: boolean,
  changes: Changes,
  missCount: number,
];

const rows: Row[] = [
  // reps_then_weight, 3 × 8–12 @ 60 kg, step 2.5
  ['top of range', barbell, range(60), w(60, 12, 12, 12), 'hit', false, { weightG: 62_500 }, 0],
  ['inside range', barbell, range(60), w(60, 12, 10, 9), 'hold', false, {}, 0],
  ['below range', barbell, range(60), w(60, 12, 10, 7), 'miss', false, {}, 1],
  ['one set not done', barbell, range(60), w(60, 12, 12), 'miss', false, {}, 1],
  ['heavier and top', barbell, range(60), w(65, 12, 12, 12), 'hit', false, { weightG: 67_500 }, 0],
  ['heavier, inside', barbell, range(60), w(65, 9, 9, 9), 'hold', false, { weightG: 65_000 }, 0],
  ['heavier, below range', barbell, range(60), w(65, 7, 7, 7), 'miss', false, {}, 1],
  ['lighter, all reps', barbell, range(60), w(55, 12, 12, 12), 'miss', false, {}, 1],
  ['lowest weight counts', barbell, range(60), [...w(65, 12, 12), ...w(62.5, 12)], 'hit', false, { weightG: 65_000 }, 0],
  ['extra set ignored', barbell, range(60), w(60, 12, 12, 12, 3), 'hit', false, { weightG: 62_500 }, 0],
  ['warm-up not counted', barbell, range(60), [...warm(20, 5), ...w(60, 12, 12, 12)], 'hit', false, { weightG: 62_500 }, 0],
  ['only warm-ups', barbell, range(60), warm(40, 10), 'none', false, {}, 0],
  ['none keeps misses', barbell, range(60, 8, 12, 2), [], 'none', false, {}, 2],
  ['hit resets misses', barbell, range(60, 8, 12, 2), w(60, 12, 12, 12), 'hit', false, { weightG: 62_500 }, 0],
  // weight_every_time, 5 × 5 @ 100 kg
  ['all reps', barbell, fives(100), w(100, 5, 5, 5, 5, 5), 'hit', false, { weightG: 102_500 }, 0],
  ['one rep short', barbell, fives(100), w(100, 5, 5, 5, 5, 4), 'miss', false, {}, 1],
  ['third miss drops', barbell, fives(100, 2), w(100, 5, 5, 5, 5, 4), 'miss', true, { weightG: 90_000 }, 0],
  ['drop rounds down', barbell, fives(62.5, 2), w(62.5, 5, 5, 5, 5, 4), 'miss', true, { weightG: 55_000 }, 0],
  ['drop stops at one step', barbell, fives(2.5, 2), w(2.5, 5, 5, 5, 5, 4), 'miss', false, {}, 3],
  ['misses keep counting', barbell, fives(2.5, 3), w(2.5, 5, 5, 5, 5, 4), 'miss', false, {}, 4],
  // other measures
  ['first weight', barbell, range(null), w(40, 12, 12, 12), 'hit', false, { weightG: 42_500 }, 0],
  ['first weight, below range', barbell, range(null), w(40, 7, 7, 7), 'miss', false, { weightG: 40_000 }, 1],
  ['bodyweight, no weight', pushUp, range(null), w(null, 12, 12, 12), 'hit', false, { repsLow: 9, repsHigh: 13 }, 0],
  ['bodyweight, weighted', pullUp, range(null, 5, 8), w(null, 8, 8, 8), 'hit', false, { weightG: 2_500 }, 0],
  ['bodyweight drop, reps', pushUp, range(null, 8, 12, 2), w(null, 7, 7, 7), 'miss', true, { repsLow: 7, repsHigh: 10 }, 0],
  ['reps drop stops at 1', pushUp, range(null, 1, 1, 2), w(null, 0, 0, 0), 'miss', false, {}, 3],
  ['added weight drops a step', pullUp, range(10, 5, 8, 2), w(10, 4, 4, 4), 'miss', true, { weightG: 7_500 }, 0],
  ['added weight drops to none', pullUp, range(2.5, 5, 8, 2), w(2.5, 4, 4, 4), 'miss', true, { weightG: null }, 0],
  ['hold weight drops to none', plank, holds(30, 2, 2.5), h(2.5, 20, 20, 20), 'miss', true, { weightG: null }, 0],
  ['heavier weighted bodyweight', pullUp, range(2.5, 5, 8), w(5, 8, 8, 8), 'hit', false, { weightG: 7_500 }, 0],
  // a step of 0: progress by reps only
  ['step 0, no weight', pullUp, byReps(range(null, 5, 8)), w(null, 8, 8, 8), 'hit', false, { repsLow: 6, repsHigh: 9 }, 0],
  ['step 0, weight stays', pullUp, byReps(range(10, 5, 8)), w(10, 8, 8, 8), 'hit', false, { repsLow: 6, repsHigh: 9 }, 0],
  ['step 0 drop, reps', pullUp, byReps(range(null, 8, 12, 2)), w(null, 7, 7, 7), 'miss', true, { repsLow: 7, repsHigh: 10 }, 0],
  ['step 0 drop, weight to 500 g', pullUp, byReps(range(12.5, 5, 8, 2)), w(12.5, 4, 4, 4), 'miss', true, { weightG: 11_000 }, 0],
  ['step 0 drop, weight to none', pullUp, byReps(range(0.5, 5, 8, 2)), w(0.5, 4, 4, 4), 'miss', true, { weightG: null }, 0],
  ['step 0 drop, weighted hold', plank, byReps(holds(30, 2, 10)), h(10, 20, 20, 20), 'miss', true, { weightG: 9_000 }, 0],
  ['first assistance', assisted, range(null), w(20, 12, 12, 12), 'hit', false, { weightG: 17_500 }, 0],
  ['assistance shrinks', assisted, range(20), w(20, 12, 12, 12), 'hit', false, { weightG: 17_500 }, 0],
  ['more assistance is lighter', assisted, range(20), [...w(20, 12, 12), ...w(25, 12)], 'miss', false, {}, 1],
  ['less assistance counts', assisted, range(20), w(15, 9, 9, 9), 'hold', false, { weightG: 15_000 }, 0],
  ['no assistance left', assisted, range(0), w(0, 12, 12, 12), 'hit', false, { repsLow: 9, repsHigh: 13 }, 0],
  ['assistance drop grows', assisted, range(20, 8, 12, 2), w(20, 7, 7, 7), 'miss', true, { weightG: 22_500 }, 0],
  ['assistance drop, exact step', assisted, range(25, 8, 12, 2), w(25, 7, 7, 7), 'miss', true, { weightG: 27_500 }, 0],
  ['hold adds 5 s', plank, holds(30), h(null, 30, 30, 30), 'hit', false, { seconds: 35 }, 0],
  ['hold short', plank, holds(30), h(null, 30, 30, 29), 'miss', false, {}, 1],
  ['heavier hold', plank, holds(30), h(5, 30, 30, 30), 'hit', false, { weightG: 5_000, seconds: 35 }, 0],
  ['hold drop', plank, holds(60, 2), h(null, 60, 60, 50), 'miss', true, { seconds: 54 }, 0],
  ['hold hit resets misses', plank, holds(30, 2), h(null, 30, 30, 30), 'hit', false, { seconds: 35 }, 0],
  ['hold, none keeps misses', plank, holds(30, 2), [], 'none', false, {}, 2],
];

test.each(rows)('%s', (_name, facts, start, sets, outcome, dropped, changes, missCount) => {
  const before = structuredClone(start);
  expect(applyResult(start, sets, facts)).toEqual({
    outcome,
    dropped,
    next: { ...before, values: { ...before.values, ...changes } as TargetValues, missCount },
  });
  expect(start).toEqual(before);
});

test.each([
  [['barbell', 'flat bench'], 2500],
  [[], 2500],
  [['dumbbell', 'flat bench'], 1000],
  [['Kettlebell'], 1000],
])('default step for %j is %i g', (equipment, stepG) => {
  expect(defaultStepG(equipment)).toBe(stepG);
});
