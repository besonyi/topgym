import { formatTarget, formatWeight } from './format';
import { exercise, reps } from './test/fixtures';

const bench = exercise('barbell-bench-press', 'Barbell Bench Press');
const pullUp = exercise('pull-up', 'Pull-Up', { measure: 'bodyweight_reps', takesAddedWeight: true });
const assisted = exercise('assisted-dip-machine', 'Assisted Dip', { weightIsAssistance: true });

describe('formatWeight', () => {
  it.each([
    [62_500, '62.5 kg'],
    [60_000, '60 kg'],
    [1_250, '1.25 kg'],
    [0, '0 kg'],
    [1_000_000, '1000 kg'],
  ])('writes %i g as %s', (weightG, text) => {
    expect(formatWeight(weightG)).toBe(text);
  });
});

describe('formatTarget', () => {
  it('writes sets, reps and weight', () => {
    expect(formatTarget(reps(3, 8, 12, 62_500), bench)).toEqual({ work: '3 × 8–12', weight: '62.5 kg' });
  });

  it('writes a single number when the range is one', () => {
    expect(formatTarget(reps(5, 5, 5, 100_000), bench)).toEqual({ work: '5 × 5', weight: '100 kg' });
  });

  it('writes holds in seconds', () => {
    expect(formatTarget({ kind: 'hold', sets: 3, seconds: 45, weightG: null }, pullUp)).toEqual({
      work: '3 × 45 s',
      weight: null,
    });
  });

  it('has no weight before one is chosen, or without added weight', () => {
    expect(formatTarget(reps(3, 8, 12, null), bench).weight).toBeNull();
    expect(formatTarget(reps(3, 8, 12, 0), pullUp).weight).toBeNull();
  });

  it('marks added weight and help', () => {
    expect(formatTarget(reps(3, 8, 12, 5_000), pullUp).weight).toBe('+5 kg');
    expect(formatTarget(reps(3, 8, 12, 20_000), assisted).weight).toBe('−20 kg');
  });
});
