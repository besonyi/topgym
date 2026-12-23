import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FinishSummary } from '@topgym/shared';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { api, hasCode, queryKeys } from '../../api';
import type { Saving } from './personSets';
import { useRest } from './restTimer';
import { forgetCurrent } from './storeWorkout';

/** A set logged just before finishing could not be saved. */
export class NotAllSaved extends Error {}

/** Whether the sheet about finishing says what is wrong; the error has no words of its own then. */
export const isAsked = (error: unknown): boolean => error instanceof NotAllSaved || hasCode(error, 'empty_workout');

/** Finishing and discarding. Both wait for the sets logged before, and both can be repeated. */
export function useEndWorkout(workoutId: string, saving: Saving) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { stopFor } = useRest();
  const path = `/api/workouts/${workoutId}`;

  const isHere = useRef(true);
  const hasEnded = useRef(false);
  // Only once this screen is gone, which would otherwise say that someone else ended the workout.
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      if (hasEnded.current) forgetCurrent(client, workoutId);
    };
  }, [client, workoutId]);
  const leave = (to: string) => {
    hasEnded.current = true;
    stopFor(workoutId);
    // Someone who went to another screen meanwhile stays there.
    if (isHere.current) void navigate(to, { replace: true });
    else forgetCurrent(client, workoutId);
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
    onSuccess: (summary) => {
      // So that its screen has everything at once.
      client.setQueryData(queryKeys.workout(workoutId), summary.workout);
      client.setQueryData(queryKeys.finishSummary(workoutId), summary);
      leave(`/history/${workoutId}`);
    },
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
        // Before the queue goes on: a set logged meanwhile has nowhere to go.
        saving.forget(() => true);
      }),
    onSuccess: () => leave('/'),
    onError,
  });
  return { finish, discard };
}
export type EndWorkout = ReturnType<typeof useEndWorkout>;
