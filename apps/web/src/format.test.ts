import { formatClock, formatGoal, formatSet, formatTarget, formatWeight } from './format';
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

describe('formatGoal', () => {
  it('writes what each set should be', () => {
    expect(formatGoal(reps(3, 8, 12, 62_500), bench)).toBe('62.5 kg × 8–12');
    expect(formatGoal(reps(5, 5, 5, null), bench)).toBe('5 reps');
    expect(formatGoal(reps(3, 6, 10, null), pullUp)).toBe('6–10 reps');
    expect(formatGoal({ kind: 'hold', sets: 3, seconds: 45, weightG: 10_000 }, pullUp)).toBe('+10 kg × 45 s');
  });
});

describe('formatSet', () => {
  const set = (more: object) => ({ reps: null, seconds: null, weightG: null, ...more });

  it('writes what was done', () => {
    expect(formatSet(set({ reps: 9, weightG: 62_500 }), bench)).toBe('62.5 kg × 9');
    expect(formatSet(set({ reps: 9, weightG: 0 }), bench)).toBe('0 kg × 9');
    expect(formatSet(set({ reps: 1 }), pullUp)).toBe('1 rep');
    expect(formatSet(set({ reps: 8, weightG: 20_000 }), assisted)).toBe('−20 kg × 8');
    expect(formatSet(set({ seconds: 45 }), pullUp)).toBe('45 s');
  });

  it('leaves out the kg where there is little room', () => {
    expect(formatSet(set({ reps: 9, weightG: 5_000 }), pullUp, { short: true })).toBe('+5 × 9');
  });
});

describe('formatClock', () => {
  it.each([
    [0, '0:00'],
    [65, '1:05'],
    [600, '10:00'],
  ])('writes %i s as %s', (seconds, text) => expect(formatClock(seconds)).toBe(text));
});
