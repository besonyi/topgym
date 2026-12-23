import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FinishSummary } from '@topgym/shared';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { api, hasCode, queryKeys } from '../../api';
import type { Saving } from './pendingSets';
import { useRest } from './restTimer';

/** A set logged just before finishing could not be saved. */
export class NotAllSaved extends Error {}

/** Finishing and discarding. Both wait for the sets logged before, and both can be repeated. */
export function useEndWorkout(workoutId: string, saving: Saving) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { stop } = useRest();
  const path = `/api/workouts/${workoutId}`;

  const hasEnded = useRef(false);
  // Only once this screen is gone, which would otherwise say that someone else ended the workout.
  useEffect(
    () => () => {
      if (!hasEnded.current) return;
      client.setQueryData(queryKeys.currentWorkout, null);
      void client.invalidateQueries({ queryKey: queryKeys.workouts });
      void client.invalidateQueries({ queryKey: queryKeys.programs });
    },
    [client],
  );
  const leave = (to: string) => {
    hasEnded.current = true;
    stop();
    void navigate(to, { replace: true });
  };
  const onError = (error: unknown) => {
    if (hasCode(error, 'not_found', 'workout_finished', 'empty_workout')) {
      void client.invalidateQueries({ queryKey: queryKeys.currentWorkout });
    }
  };

  const finish = useMutation({
    mutationFn: () =>
      saving.run(() => {
        if (!saving.isEmpty()) throw new NotAllSaved();
        return api<FinishSummary>('POST', `${path}/finish`);
      }),
    onSuccess: () => leave(`/history/${workoutId}`),
    onError,
  });
  const discard = useMutation({
    mutationFn: () =>
      saving.run(async () => {
        try {
          await api<void>('DELETE', path);
        } catch (error) {
          // Gone already, perhaps by a try whose answer was lost.
          if (!hasCode(error, 'not_found')) throw error;
        }
      }),
    onSuccess: () => {
      saving.drop(() => true);
      leave('/');
    },
    onError,
  });
  return { finish, discard };
}
export type EndWorkout = ReturnType<typeof useEndWorkout>;
