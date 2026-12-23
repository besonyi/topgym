import type { ExerciseSummary, SetView, WorkoutBlockView } from '@topgym/shared';
import { workingSets } from './progress';

/** What to start from when nothing says how much: neither a target nor a set done before. */
const START = { reps: 10, seconds: 30 };

export type SetValues = Pick<SetView, 'reps' | 'seconds' | 'weightG'>;

const isWorking = ({ warmUp }: SetView) => !warmUp;
const sameWeight = (a: number | null, b: number | null) => (a ?? 0) === (b ?? 0);

/**
 * What the next set starts at: what this workout did, else what the target asks for, else what was
 * done last time. `setIndex` counts working sets from 0. No weight in a target means that none was
 * chosen yet, or with `weightIsOptional` that none is added.
 */
export function prefill(
  { target, sets, lastSets }: Pick<WorkoutBlockView, 'target' | 'sets' | 'lastSets'>,
  setIndex: number,
  { weightIsOptional = false } = {},
): SetValues {
  const done = sets.findLast(isWorking);
  const last = lastSets[setIndex];
  const lastWeightG = (last ?? lastSets.at(-1))?.weightG ?? null;

  if (!target) {
    const like = done ?? last ?? lastSets.at(-1);
    return {
      reps: like ? like.reps : START.reps,
      seconds: like ? like.seconds : START.seconds,
      weightG: done ? done.weightG : lastWeightG,
    };
  }
  const asked = target.weightG ?? (weightIsOptional ? null : lastWeightG);
  const weightG = done ? done.weightG : asked;
  if (target.kind === 'hold') return { reps: null, seconds: target.seconds, weightG };

  // Within the range, so that a set done as planned never counts as a miss.
  const lastReps = last && sameWeight(last.weightG, weightG) ? (last.reps ?? 0) : 0;
  const reps = Math.min(target.repsHigh, Math.max(target.repsLow, lastReps));
  return { reps, seconds: null, weightG };
}

/** What a set that is added to a block starts at. */
export const prefillNext = (block: WorkoutBlockView, { measure }: ExerciseSummary): SetValues =>
  prefill(block, workingSets(block).length, { weightIsOptional: measure !== 'weight_reps' });
