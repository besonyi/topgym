import type { PlannedBlockInput, ProgramInput, TargetValues } from '@topgym/shared';
import type { LightMyRequestResponse } from 'fastify';

export const reps = (sets: number, repsLow: number, repsHigh: number, weightG: number | null = null): TargetValues => ({
  kind: 'reps',
  sets,
  repsLow,
  repsHigh,
  weightG,
});
export const hold = (sets: number, seconds: number, weightG: number | null = null): TargetValues => ({
  kind: 'hold',
  sets,
  seconds,
  weightG,
});

export const block = (
  exerciseId: string,
  values: TargetValues,
  more: Partial<PlannedBlockInput> = {},
): PlannedBlockInput => ({
  exerciseId,
  restSeconds: 90,
  rule: 'reps_then_weight',
  stepG: 2500,
  values,
  ...more,
});

export const squat = (weightG: number | null = 60_000, more: Partial<PlannedBlockInput> = {}) =>
  block('barbell-squat', reps(5, 5, 5, weightG), { rule: 'weight_every_time', ...more });
export const bench = (weightG: number | null = 40_000) => block('barbell-bench-press', reps(3, 8, 12, weightG));

/** One planned workout per list of blocks, named A, B, C and so on. */
export const program = (days: PlannedBlockInput[][], more: Partial<ProgramInput> = {}): ProgramInput => ({
  name: 'Strength',
  weeks: 2,
  plannedWorkouts: days.map((blocks, index) => ({ name: 'ABCDEFGHIJKLMN'[index], blocks })),
  ...more,
});

export const answer = (response: LightMyRequestResponse) => [response.statusCode, response.json()];
export const VALIDATION = [400, { error: 'validation' }];
