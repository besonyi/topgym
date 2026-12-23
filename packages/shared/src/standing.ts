import type { ProgramStatus } from './schemas';

/** Where a program stands. Without a next planned workout it was never activated, or is finished. */
export interface Standing {
  status: ProgramStatus;
  week: number;
  nextPlannedWorkoutId: string | null;
}

const finishedIn = (week: number): Standing => ({ status: 'finished', week, nextPlannedWorkoutId: null });

export function startOfNextWeek({ status, week }: Standing, weeks: number, first: string): Standing {
  return week < weeks ? { status, week: week + 1, nextPlannedWorkoutId: first } : finishedIn(week);
}

/**
 * Where a program stands after its weeks and its planned workouts were changed. `before` and `after`
 * are the ids of the planned workouts in order.
 */
export function standingAfterEdit(standing: Standing, weeks: number, before: string[], after: string[]): Standing {
  const { status, week, nextPlannedWorkoutId: next } = standing;
  if (week > weeks) return finishedIn(weeks);
  if (next === null || after.includes(next)) return { status, week, nextPlannedWorkoutId: next };

  // The next one was deleted. What follows those already done this week took its place; failing
  // that, one that was still to come and has been moved forward.
  const done = new Set(before.slice(0, before.indexOf(next)));
  const toCome = new Set(before.slice(before.indexOf(next)));
  const lastDone = Math.max(-1, ...after.map((id, index) => (done.has(id) ? index : -1)));
  const inItsPlace = after[lastDone + 1] ?? after.find((id) => toCome.has(id));
  return inItsPlace ? { status, week, nextPlannedWorkoutId: inItsPlace } : startOfNextWeek(standing, weeks, after[0]);
}
