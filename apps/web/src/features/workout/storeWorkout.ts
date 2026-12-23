import type { QueryClient } from '@tanstack/react-query';
import type { WorkoutView } from '@topgym/shared';
import { queryKeys } from '../../api';

/** Shows a workout as the API just answered with it; an answer still on its way is older. */
export function storeWorkout(client: QueryClient, workout: WorkoutView): void {
  if (!workout.finishedAt) {
    void client.cancelQueries({ queryKey: queryKeys.currentWorkout });
    client.setQueryData(queryKeys.currentWorkout, workout);
    return;
  }
  // Finished on another phone. A set that was saved since is a correction, which can change targets.
  client.setQueryData(queryKeys.workout(workout.id), workout);
  forgetCurrent(client, workout.id);
}

/** A workout as the API last answered with it, in progress or finished. */
export function knownWorkout(client: QueryClient, workoutId: string): WorkoutView | undefined {
  const current = client.getQueryData<WorkoutView | null>(queryKeys.currentWorkout);
  return current?.id === workoutId ? current : client.getQueryData<WorkoutView>(queryKeys.workout(workoutId));
}

/** This workout is no longer in progress. Another one may be, on another phone. */
export function forgetCurrent(client: QueryClient, workoutId: string): void {
  const current = client.getQueryData<WorkoutView | null>(queryKeys.currentWorkout);
  if (current?.id === workoutId) {
    void client.cancelQueries({ queryKey: queryKeys.currentWorkout });
    client.setQueryData(queryKeys.currentWorkout, null);
  }
  void client.invalidateQueries({ queryKey: queryKeys.workouts });
  void client.invalidateQueries({ queryKey: queryKeys.programs });
}
