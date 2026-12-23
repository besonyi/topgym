import type { ExerciseFacts } from './exercises';

export type SetRule = 'reps_then_weight' | 'weight_every_time';

export type TargetValues =
  | { kind: 'reps'; sets: number; repsLow: number; repsHigh: number; weightG: number | null }
  | { kind: 'hold'; sets: number; seconds: number; weightG: number | null };

export interface TargetState {
  rule: SetRule;
  /** 0 on a bodyweight exercise: progress by reps only. weight_reps needs a step above 0. */
  stepG: number;
  values: TargetValues;
  missCount: number;
}

export interface SetResult {
  reps: number | null;
  seconds: number | null;
  weightG: number | null;
  warmUp: boolean;
}

export const OUTCOMES = ['hit', 'hold', 'miss', 'none'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface RuleResult {
  outcome: Outcome;
  dropped: boolean;
  next: TargetState;
}

const HOLD_STEP_S = 5;
export const MISSES_BEFORE_DROP = 3;
/** What a lowered weight is rounded down to when the step is 0. */
const DROP_STEP_G = 500;

/**
 * Judges one workout's sets of an exercise against its target and returns the
 * target for next time. `rule` needs no branch: weight_every_time has
 * repsLow equal to repsHigh, so it can never give a hold.
 */
export function applyResult(state: TargetState, sets: SetResult[], facts: ExerciseFacts): RuleResult {
  const { values } = state;
  const counted = sets.filter((set) => !set.warmUp).slice(0, values.sets);
  if (counted.length === 0) return { outcome: 'none', dropped: false, next: state };

  // The weakest weight across the sets: the lowest, or the most assistance.
  const weights = counted.map((set) => set.weightG ?? 0);
  const usedG = facts.weightIsAssistance ? Math.max(...weights) : Math.min(...weights);

  const notChosen = values.weightG === null && facts.measure === 'weight_reps';
  const targetG = notChosen ? usedG : (values.weightG ?? 0);
  // Positive when harder than the target, negative when easier.
  const harderByG = facts.weightIsAssistance ? targetG - usedG : usedG - targetG;

  const current = notChosen ? { ...values, weightG: usedG } : values;
  const outcome = harderByG < 0 ? 'miss' : judge(current, counted);

  if (outcome === 'miss') {
    const missCount = state.missCount + 1;
    const eased = missCount >= MISSES_BEFORE_DROP ? drop(current, state.stepG, facts) : current;
    // A target that cannot get any easier keeps counting, and is tried again next miss.
    const dropped = !sameValues(eased, current);
    return {
      outcome,
      dropped,
      next: { ...state, values: eased, missCount: dropped ? 0 : missCount },
    };
  }

  const carried = harderByG > 0 ? { ...current, weightG: usedG } : current;
  return {
    outcome,
    dropped: false,
    next: {
      ...state,
      values: outcome === 'hit' ? advance(carried, state.stepG, facts) : carried,
      missCount: 0,
    },
  };
}

function judge(values: TargetValues, counted: SetResult[]): 'hit' | 'hold' | 'miss' {
  if (counted.length < values.sets) return 'miss';
  if (values.kind === 'hold') {
    return counted.every((set) => (set.seconds ?? 0) >= values.seconds) ? 'hit' : 'miss';
  }
  if (counted.every((set) => (set.reps ?? 0) >= values.repsHigh)) return 'hit';
  return counted.every((set) => (set.reps ?? 0) >= values.repsLow) ? 'hold' : 'miss';
}

/** The harder target after a hit. */
function advance(values: TargetValues, stepG: number, facts: ExerciseFacts): TargetValues {
  if (values.kind === 'hold') return { ...values, seconds: values.seconds + HOLD_STEP_S };

  const weightG = values.weightG ?? 0;
  if (facts.weightIsAssistance) {
    if (weightG > 0) return { ...values, weightG: Math.max(0, weightG - stepG) };
  } else if (facts.measure === 'weight_reps' || (facts.takesAddedWeight && stepG > 0)) {
    return { ...values, weightG: weightG + stepG };
  }
  return { ...values, repsLow: values.repsLow + 1, repsHigh: values.repsHigh + 1 };
}

function sameValues(a: TargetValues, b: TargetValues): boolean {
  if (a.kind === 'hold') return b.kind === 'hold' && a.weightG === b.weightG && a.seconds === b.seconds;
  return b.kind === 'reps' && a.weightG === b.weightG && a.repsLow === b.repsLow && a.repsHigh === b.repsHigh;
}

/** The easier target after three misses in a row. */
function drop(values: TargetValues, ownStepG: number, facts: ExerciseFacts): TargetValues {
  const stepG = ownStepG || DROP_STEP_G;
  const weightG = values.weightG ?? 0;
  // Multiply before dividing: 25000 * 1.1 is not exactly 27500.
  if (weightG > 0 && facts.weightIsAssistance) {
    return { ...values, weightG: Math.ceil((weightG * 11) / (10 * stepG)) * stepG };
  }
  if (weightG > 0) {
    const lowered = Math.floor((weightG * 9) / (10 * stepG)) * stepG;
    if (facts.measure === 'weight_reps') {
      // At least one step, but never above where the target already was.
      return { ...values, weightG: Math.max(lowered, Math.min(stepG, weightG)) };
    }
    // Added weight can come off altogether.
    return { ...values, weightG: lowered === 0 ? null : lowered };
  }
  const less = (n: number) => Math.max(1, Math.floor((n * 9) / 10));
  return values.kind === 'hold'
    ? { ...values, seconds: less(values.seconds) }
    : { ...values, repsLow: less(values.repsLow), repsHigh: less(values.repsHigh) };
}
