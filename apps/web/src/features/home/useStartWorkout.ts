import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { StartWorkoutInput, WorkoutView } from '@topgym/shared';
import { useNavigate } from 'react-router';
import { api, hasCode, queries, queryKeys } from '../../api';

/** Starts a workout and opens it, or opens the one that was started on another phone. */
export function useStartWorkout() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async (input: StartWorkoutInput): Promise<WorkoutView | null> => {
      try {
        return await api<WorkoutView>('POST', '/api/workouts', input);
      } catch (error) {
        if (!hasCode(error, 'workout_in_progress')) throw error;
        // Null if it was finished just now.
        return client.fetchQuery({ ...queries.currentWorkout, staleTime: 0 });
      }
    },
    onSuccess: (workout) => {
      client.setQueryData(queryKeys.currentWorkout, workout);
      if (workout) void navigate('/workout');
      else void client.invalidateQueries({ queryKey: queryKeys.programs });
    },
    // The program may have been changed or deleted meanwhile: show it as it is.
    onError: (error) => {
      if (!hasCode(error, 'program_not_active', 'not_found')) return;
      return client.invalidateQueries({ queryKey: queryKeys.programs });
    },
  });
}
