import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SetInput, WorkoutView } from '@topgym/shared';
import { createContext, use, useEffect, useState, useSyncExternalStore } from 'react';
import { api, hasCode, queryKeys } from '../../api';
import { reactToError } from '../../queryClient';
import { useUnsavedStore } from '../../unsavedWork';
import { PendingSets, type LoggedSet, type PendingSet } from './pendingSets';
import { storedSetsOf, storeFor, type StoredSet } from './storedSets';
import { storeWorkout } from './storeWorkout';

type Send = (workoutId: string, pending: PendingSet) => Promise<void>;

/** The unsaved sets of one workout. */
interface UnsavedOf {
  workoutId: string;
  pending: PendingSet[];
}

/**
 * The sets on their way to the API for everything one person logs, with a queue for each workout.
 * It begins with what they left unsaved on this phone, and outlives the screens.
 */
export class PersonSets {
  private readonly queues = new Map<string, PendingSets>();
  private readonly listeners = new Set<() => void>();
  private snapshot: UnsavedOf[] = [];
  private signIn?: number;

  constructor(
    private readonly personId: string,
    private readonly send: Send,
  ) {
    const left = storedSetsOf(personId);
    for (const id of new Set(left.map(({ workoutId }) => workoutId))) {
      this.add(
        id,
        left.filter(({ workoutId }) => workoutId === id),
      );
    }
    this.changed();
  }

  of(workoutId: string): PendingSets {
    return this.queues.get(workoutId) ?? this.add(workoutId);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** The workouts with anything unsaved. The same array until something changes. */
  readonly read = (): UnsavedOf[] => this.snapshot;

  /** Someone is signed in: see `PendingSets.resume`. */
  resume(signIn: number): void {
    this.signIn = signIn;
    for (const queue of this.queues.values()) queue.resume(signIn);
  }

  readonly reconnected = (): void => {
    for (const queue of this.queues.values()) queue.reconnected();
  };

  private add(workoutId: string, left?: StoredSet[]): PendingSets {
    const send = async (pending: PendingSet) => {
      await this.send(workoutId, pending);
      for (const queue of this.queues.values()) queue.retryLost();
    };
    const queue = new PendingSets(send, storeFor(this.personId, workoutId), left);
    if (this.signIn !== undefined) queue.resume(this.signIn);
    queue.subscribe(() => this.changed());
    this.queues.set(workoutId, queue);
    return queue;
  }

  private changed(): void {
    this.snapshot = [...this.queues]
      .map(([workoutId, queue]) => ({ workoutId, pending: queue.read().pending }))
      .filter(({ pending }) => pending.length > 0);
    this.listeners.forEach((listener) => listener());
  }
}

async function sendSet(client: QueryClient, workoutId: string, { set, deleted }: PendingSet): Promise<void> {
  const { id, ...input } = set;
  const path = `/api/workouts/${workoutId}/sets/${id}`;
  try {
    const answer = deleted ? api<WorkoutView>('DELETE', path) : api<WorkoutView>('PUT', path, input satisfies SetInput);
    storeWorkout(client, await answer);
  } catch (error) {
    // Its exercise was swapped or removed on another phone, or the workout is gone: show what there is.
    if (hasCode(error, 'exercise_changed', 'not_found')) {
      void client.invalidateQueries({ queryKey: queryKeys.workouts });
    }
    reactToError(client, error);
    // With its workout, the set is deleted as well.
    if (deleted && hasCode(error, 'not_found')) return;
    throw error;
  }
}

const KEY = 'sets';

/** The unsaved sets of this person, from before the sign-in ended or the app was closed. */
export function useLeftSets(personId: string): PersonSets {
  const client = useQueryClient();
  const store = useUnsavedStore();
  const [sets] = useState(
    () =>
      (store.read(KEY) as PersonSets | undefined) ??
      new PersonSets(personId, (workoutId, pending) => sendSet(client, workoutId, pending)),
  );
  useEffect(() => store.write(KEY, sets), [store, sets]);
  return sets;
}

export const PersonSetsContext = createContext<PersonSets | null>(null);

export function usePersonSets(): PersonSets {
  const sets = use(PersonSetsContext);
  if (!sets) throw new Error('There is no PersonSetsProvider');
  return sets;
}

/** Every workout of this person with sets that are not saved, whether or not they are on their way. */
export function useUnsavedSets(): UnsavedOf[] {
  const sets = usePersonSets();
  return useSyncExternalStore(sets.subscribe, sets.read);
}

/** How many sets signing out would lose. */
export function useUnsavedCount(sets: PersonSets): number {
  const unsaved = useSyncExternalStore(sets.subscribe, sets.read);
  return unsaved.reduce((sum, { pending }) => sum + pending.length, 0);
}

/** The sets of a workout that are not saved yet, and how to save them. */
export function usePendingSets(workoutId: string) {
  const sets = usePersonSets().of(workoutId);
  const { pending, states } = useSyncExternalStore(sets.subscribe, sets.read);
  useEffect(() => sets.retryAll(), [sets]);

  return {
    workoutId,
    pending,
    states,
    /** What is pending at this moment, for something that took a while. */
    now: () => sets.read().pending,
    save: (set: LoggedSet) => sets.save(set),
    remove: (set: LoggedSet) => sets.remove(set),
    retry: (id: string) => sets.retry(id),
    retryAll: () => sets.retryAll(),
    forget: (isForgotten: (set: LoggedSet) => boolean) => sets.forget(isForgotten),
    run: <Result,>(change: () => Promise<Result>) => sets.run(change),
    /** What is unsaved at this moment, for a change that waited in the queue. */
    isEmpty: () => sets.isEmpty,
  };
}
export type Saving = ReturnType<typeof usePendingSets>;
