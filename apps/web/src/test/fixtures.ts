import type {
  ExerciseSummary,
  Person,
  PlannedBlockView,
  PlannedWorkoutView,
  ProgramView,
  TargetValues,
  WorkoutView,
} from '@topgym/shared';

export const person = (more: Partial<Person> = {}): Person => ({
  id: 'p-mara',
  username: 'mara',
  language: 'en',
  isAdmin: false,
  mustChangePassword: false,
  ...more,
});

export const exercise = (id: string, nameEn: string, more: Partial<ExerciseSummary> = {}): ExerciseSummary => ({
  id,
  nameEn,
  nameRo: null,
  aliases: [],
  primaryMuscles: [],
  secondaryMuscles: [],
  equipment: [],
  defaultStepG: 2500,
  measure: 'weight_reps',
  takesAddedWeight: false,
  weightIsAssistance: false,
  ...more,
});

export const EXERCISES = [
  exercise('barbell-bench-press', 'Barbell Bench Press'),
  exercise('plank', 'Plank', { measure: 'duration' }),
];

export const reps = (sets: number, repsLow: number, repsHigh: number, weightG: number | null): TargetValues => ({
  kind: 'reps',
  sets,
  repsLow,
  repsHigh,
  weightG,
});

export const plannedBlock = (exerciseId: string, values: TargetValues): PlannedBlockView => ({
  id: `block-${exerciseId}`,
  exerciseId,
  restSeconds: 90,
  rule: 'reps_then_weight',
  stepG: 2500,
  values,
  targetId: `target-${exerciseId}`,
  missCount: 0,
});

export const plannedWorkout = (id: string, name: string, blocks?: PlannedBlockView[]): PlannedWorkoutView => ({
  id,
  name,
  blocks: blocks ?? [plannedBlock('barbell-bench-press', reps(3, 8, 12, 62_500))],
});

/** Active, in week 3 of 8, with Push next and Pull after it. */
export const program = (more: Partial<ProgramView> = {}): ProgramView => ({
  id: 'program-1',
  name: 'Winter strength',
  weeks: 8,
  version: 1,
  status: 'active',
  week: 3,
  nextPlannedWorkoutId: 'push',
  plannedWorkouts: [plannedWorkout('push', 'Push'), plannedWorkout('pull', 'Pull')],
  ...more,
});

export const workout = (more: Partial<WorkoutView> = {}): WorkoutView => ({
  id: 'workout-1',
  name: 'Push',
  programId: 'program-1',
  startedAt: '2026-12-23T17:05:00.000Z',
  finishedAt: null,
  blocks: [],
  ...more,
});
