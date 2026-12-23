import type { PlannedWorkoutView, ProgramView } from '@topgym/shared';

/** The next planned workout of a program and its place; null when the program has none. */
export function nextWorkout(program: ProgramView): { planned: PlannedWorkoutView; index: number } | null {
  const index = program.plannedWorkouts.findIndex(({ id }) => id === program.nextPlannedWorkoutId);
  return program.status === 'active' && index >= 0 ? { planned: program.plannedWorkouts[index], index } : null;
}

/** What comes after the next one; null when that is the last of the program. */
export function workoutAfterNext(program: ProgramView): PlannedWorkoutView | null {
  const { plannedWorkouts, week, weeks } = program;
  const next = nextWorkout(program);
  if (!next) return null;
  return plannedWorkouts[next.index + 1] ?? (week < weeks ? plannedWorkouts[0] : null);
}
