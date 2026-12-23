import type {
  ExerciseSummary,
  ListedWorkout,
  Person,
  PlannedBlockView,
  PlannedWorkoutView,
  ProgramView,
  SetView,
  TargetChange,
  TargetValues,
  WorkoutBlockView,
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
  exercise('barbell-bench-press', 'Barbell Bench Press', {
    aliases: ['Bench Press', 'BB Bench Press', 'Flat Bench Press'],
    primaryMuscles: ['Chest'],
    equipment: ['Barbell', 'Bench'],
  }),
  exercise('plank', 'Plank', { measure: 'duration', primaryMuscles: ['Core'], equipment: ['Bodyweight'] }),
];
export const DUMBBELL_ROW = exercise('dumbbell-row', 'Dumbbell Row', {
  primaryMuscles: ['Back'],
  equipment: ['Dumbbell', 'Bench'],
  defaultStepG: 1000,
});
export const PULL_UP = exercise('pull-up', 'Pull-Up', {
  measure: 'bodyweight_reps',
  takesAddedWeight: true,
  primaryMuscles: ['Back'],
  equipment: ['Pull-up Bar'],
});
export const ASSISTED_DIP = exercise('assisted-dip-machine', 'Assisted Dip Machine', {
  weightIsAssistance: true,
  primaryMuscles: ['Triceps'],
  equipment: ['Machine'],
});
export const RIDE = exercise('steady-state-ride', 'Steady State Ride', {
  measure: 'distance_time',
  primaryMuscles: ['Quadriceps'],
  equipment: ['Bicycle'],
});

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

/** Push, on 21 December, in 55 minutes. */
export const finished = (more: Partial<WorkoutView> = {}): WorkoutView =>
  workout({ startedAt: '2026-12-21T17:05:00.000Z', finishedAt: '2026-12-21T18:00:00.000Z', ...more });

/** So many finished workouts, newest first: one a day at noon, back from 20 December. */
export const finishedList = (count: number, from = 0): ListedWorkout[] =>
  Array.from({ length: count }, (_, at) => {
    const finishedAt = new Date(Date.UTC(2026, 11, 20 - from - at, 12)).toISOString();
    return finished({ id: `past-${from + at}`, name: `Push ${from + at}`, startedAt: finishedAt, finishedAt });
  });

/** What a workout did to a target: a hit, unless it says otherwise. */
export const targetChange = (
  exerciseId: string,
  before: TargetValues,
  after: TargetValues,
  more: Partial<TargetChange> = {},
): TargetChange => ({
  exerciseId,
  outcome: 'hit',
  dropped: false,
  before,
  after,
  misses: 0,
  rule: 'reps_then_weight',
  ...more,
});

/** A working set of so many reps with so many grams. */
export const doneSet = (id: string, reps: number, weightG: number | null, more: Partial<SetView> = {}): SetView => ({
  id,
  position: 0,
  reps,
  seconds: null,
  weightG,
  warmUp: false,
  loggedAt: '2026-12-23T17:10:00.000Z',
  ...more,
});

export const workoutBlock = (
  exerciseId: string,
  target: TargetValues | null,
  more: Partial<WorkoutBlockView> = {},
): WorkoutBlockView => ({
  id: `today-${exerciseId}`,
  exerciseId,
  restSeconds: 90,
  swapped: false,
  target,
  stepG: target && 2500,
  sets: [],
  lastSets: [],
  ...more,
});
