import { doneSet, reps, workoutBlock } from '../../test/fixtures';
import { prefill } from './prefill';

const bench = (more = {}) => workoutBlock('barbell-bench-press', reps(3, 8, 12, 60_000), more);
const last = (weightG: number | null, ...counts: number[]) =>
  counts.map((count, at) => doneSet(`last-${at}`, count, weightG, { position: at }));

describe('prefill', () => {
  it('starts at the weight of the target and its lowest reps', () => {
    expect(prefill(bench(), 0)).toEqual({ reps: 8, seconds: null, weightG: 60_000 });
  });

  it('takes the reps of last time for that set when the weight is the same', () => {
    const block = bench({ lastSets: last(60_000, 11, 10, 9) });
    expect([0, 1, 2].map((at) => prefill(block, at).reps)).toEqual([11, 10, 9]);
    // Fewer sets last time.
    expect(prefill(block, 3).reps).toBe(8);
  });

  it('starts at the lowest reps when the weight is another than last time', () => {
    expect(prefill(bench({ lastSets: last(57_500, 12, 12, 12) }), 0)).toMatchObject({ reps: 8, weightG: 60_000 });
  });

  it('never starts outside the range, so that a set done as planned is never a miss', () => {
    const block = bench({ lastSets: last(60_000, 6, 14) });
    expect([0, 1].map((at) => prefill(block, at).reps)).toEqual([8, 12]);
  });

  it('carries a weight changed on the first set to the next, but not that of a warm-up', () => {
    const sets = [doneSet('a', 9, 62_500), doneSet('b', 5, 20_000, { position: 1, warmUp: true })];
    const block = bench({ sets, lastSets: last(60_000, 11, 10) });
    expect(prefill(block, 1)).toEqual({ reps: 8, seconds: null, weightG: 62_500 });
    expect(prefill(bench({ sets: [sets[1]] }), 0).weightG).toBe(60_000);
  });

  it('goes by last time where the target has no weight yet, and by nothing the first time', () => {
    const open = workoutBlock('barbell-bench-press', reps(3, 8, 12, null));
    expect(prefill({ ...open, lastSets: last(50_000, 9, 9) }, 0)).toMatchObject({ reps: 9, weightG: 50_000 });
    expect(prefill(open, 0)).toMatchObject({ reps: 8, weightG: null });
  });

  it('adds no weight where the target adds none, whatever last time had', () => {
    const pullUps = workoutBlock('pull-up', reps(3, 6, 10, null), { lastSets: last(5000, 8) });
    expect(prefill(pullUps, 0, { weightIsOptional: true })).toMatchObject({ reps: 6, weightG: null });
  });

  it('takes the seconds of a hold from its target', () => {
    const plank = workoutBlock('plank', { kind: 'hold', sets: 3, seconds: 45, weightG: null });
    expect(prefill(plank, 0)).toEqual({ reps: null, seconds: 45, weightG: null });
  });

  it('goes by this workout, then by last time, without a target', () => {
    const block = workoutBlock('barbell-bench-press', null, { lastSets: last(40_000, 12, 10) });
    expect(prefill(block, 0)).toMatchObject({ reps: 12, weightG: 40_000 });
    expect(prefill({ ...block, sets: [doneSet('a', 7, 45_000)] }, 1)).toMatchObject({ reps: 7, weightG: 45_000 });
  });
});
