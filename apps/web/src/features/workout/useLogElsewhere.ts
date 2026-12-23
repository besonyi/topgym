import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { strayOf, withPending, type PendingSet } from './pendingSets';
import type { Saving } from './personSets';
import { nextPosition } from './progress';
import { knownWorkout } from './storeWorkout';

/** Adds an exercise, unless `isNeeded` says no when its turn comes. */
export type AddIfNeeded = (exerciseId: string, isNeeded: () => boolean) => Promise<unknown>;

/**
 * Logs a set that waits for a decision to its exercise at another place, and adds the exercise if
 * it is nowhere. That can take a while, so everything is looked up as it is by then: the set may be
 * given up, the exercise there already, and other sets logged to it.
 */
export function useLogElsewhere(saving: Saving, onAdd?: AddIfNeeded) {
  const client = useQueryClient();
  /** The sets on their way there. */
  const [movingIds, setMovingIds] = useState<ReadonlySet<string>>(new Set());

  const logElsewhere = async ({ set: { id, exerciseId } }: PendingSet): Promise<void> => {
    const waiting = () => {
      const workout = knownWorkout(client, saving.workoutId);
      const one = saving.now().find(({ set }) => set.id === id);
      return workout && one && strayOf(workout, one) ? one.set : undefined;
    };
    const place = () => {
      const workout = knownWorkout(client, saving.workoutId);
      return workout && withPending(workout, saving.now()).blocks.find((block) => block.exerciseId === exerciseId);
    };

    setMovingIds((ids) => new Set(ids).add(id));
    if (!place()) await onAdd?.(exerciseId, () => waiting() !== undefined && place() === undefined);
    setMovingIds((ids) => new Set([...ids].filter((other) => other !== id)));
    const [set, block] = [waiting(), place()];
    if (set && block) saving.save({ ...set, blockId: block.id, position: nextPosition(block) });
  };
  return { movingIds, logElsewhere };
}
