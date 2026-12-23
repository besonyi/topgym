import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AddBlockInput, MoveBlockInput, SwapInput, WorkoutView } from '@topgym/shared';
import { useRef, useState } from 'react';
import { api, queries, queryKeys, type Method } from '../../api';
import type { Saving } from './personSets';
import { storeWorkout } from './storeWorkout';

interface Change {
  method: Method;
  /** After `/blocks`. */
  path: string;
  body?: AddBlockInput | MoveBlockInput | SwapInput;
  /** Asked when its turn comes; it is not sent if things have changed so that it need not be. */
  isNeeded?: () => boolean;
}

/**
 * Changes to the exercises of a workout, one after another and after the sets logged before them.
 * Each can be repeated without harm. Each function gives whether it worked; `error` says why not.
 */
export function useBlockChanges(workoutId: string, saving: Saving) {
  const client = useQueryClient();
  /** The id made for an exercise that is being added, until it is known to be there. */
  const [newIds] = useState(() => new Map<string, string>());
  /** After a failure nobody knows what the workout looks like, so it is loaded before the next try. */
  const isUnsure = useRef(false);
  const change = useMutation({
    mutationFn: ({ method, path, body, isNeeded }: Change) =>
      saving.run(async () => {
        if (isUnsure.current) await client.query({ ...queries.currentWorkout, staleTime: 0 });
        isUnsure.current = false;
        if (isNeeded && !isNeeded()) return;
        isUnsure.current = true;
        // Stored before the next one has its turn, which may ask whether it is still needed.
        storeWorkout(client, await api<WorkoutView>(method, `/api/workouts/${workoutId}/blocks${path}`, body));
        isUnsure.current = false;
      }),
    onError: () => void client.invalidateQueries({ queryKey: queryKeys.currentWorkout }),
  });
  const send = (input: Change): Promise<boolean> =>
    change.mutateAsync(input).then(
      () => true,
      () => false,
    );

  return {
    isPending: change.isPending,
    error: change.error,
    reset: change.reset,
    /** Gives the id of the new block. With `isNeeded` there may be none, so look for the exercise then. */
    add: async (exerciseId: string, position: number, isNeeded?: () => boolean): Promise<string | undefined> => {
      const id = newIds.get(exerciseId) ?? crypto.randomUUID();
      newIds.set(exerciseId, id);
      if (!(await send({ method: 'POST', path: '', body: { id, exerciseId, position }, isNeeded }))) return undefined;
      newIds.delete(exerciseId);
      return id;
    },
    move: (id: string, position: number) => send({ method: 'PATCH', path: `/${id}`, body: { position } }),
    remove: (id: string) => send({ method: 'DELETE', path: `/${id}` }),
    swap: async (id: string, input: SwapInput) => {
      const isSwapped = await send({ method: 'POST', path: `/${id}/swap`, body: input });
      if (isSwapped && input.permanent) void client.invalidateQueries({ queryKey: queryKeys.programs });
      return isSwapped;
    },
  };
}
export type BlockChanges = ReturnType<typeof useBlockChanges>;
