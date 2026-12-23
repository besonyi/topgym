import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SetInput, WorkoutView } from '@topgym/shared';
import { createContext, use, useEffect, useState, useSyncExternalStore } from 'react';
import { api, hasCode, queryKeys } from '../../api';
import { reactToError } from '../../queryClient';
import { useUnsavedStore, type UnsavedWork } from '../../unsavedWork';
import { staySignedIn } from '../auth/useSignOut';
import { PendingSets, type LoggedSet, type PendingSet } from './pendingSets';
import { storedSetsOf, storeFor } from './storedSets';
import { storeWorkout } from './storeWorkout';

/** How the queues reach the API; both store its answer before they resolve. */
interface Requests {
  send: (workoutId: string, pending: PendingSet) => Promise<void>;
  reload: (workoutId: string) => Promise<void>;
}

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
    private readonly requests: Requests,
  ) {
    this.readAgain();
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

  /** Adds what another tab has stored since. */
  readAgain(): void {
    for (const { workoutId, ...stored } of storedSetsOf(this.personId)) this.of(workoutId).addStored(stored);
  }

  /** The connection, the person or another tab may have changed something: see `PendingSets.reconnected`. */
  readonly reconnected = (): void => {
    this.readAgain();
    for (const queue of this.queues.values()) queue.reconnected();
  };

  private add(workoutId: string): PendingSets {
    const send = async (pending: PendingSet) => {
      await this.requests.send(workoutId, pending);
      for (const queue of this.queues.values()) queue.retryLost();
    };
    const queue = new PendingSets(send, storeFor(this.personId, workoutId), () => this.requests.reload(workoutId));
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

/** Another tab saved or gave up a set of this workout. */
async function reloadWorkout(client: QueryClient, workoutId: string): Promise<void> {
  try {
    storeWorkout(client, await api<WorkoutView>('GET', `/api/workouts/${workoutId}`));
  } catch (error) {
    reactToError(client, error);
    if (!hasCode(error, 'not_found')) throw error;
    void client.invalidateQueries({ queryKey: queryKeys.workouts });
  }
}

const KEY = 'sets';

/** The sets of whoever was signed in here last, if any. */
export const leftSets = (store: UnsavedWork) => store.read(KEY) as PersonSets | undefined;

/** Whether closing the app loses any of these. */
export const isLostOnClosing = (pending: PendingSet[]): boolean => pending.some(({ isStored }) => !isStored);

/** How many sets signing out would lose. */
export const countUnsaved = (unsaved: UnsavedOf[]): number =>
  unsaved.reduce((sum, { pending }) => sum + pending.length, 0);

/** The unsaved sets of this person, from before the sign-in ended or the app was closed. */
export function useLeftSets(personId: string): PersonSets {
  const client = useQueryClient();
  const store = useUnsavedStore();
  const [sets] = useState(
    () =>
      leftSets(store) ??
      new PersonSets(personId, {
        send: (workoutId, pending) => sendSet(client, workoutId, pending),
        reload: (workoutId) => reloadWorkout(client, workoutId),
      }),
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

/** The sets of a workout that are not saved yet, and how to save them. */
export function usePendingSets(workoutId: string) {
  const client = useQueryClient();
  const sets = usePersonSets().of(workoutId);
  const { pending, states } = useSyncExternalStore(sets.subscribe, sets.read);
  useEffect(() => sets.retryAll(), [sets]);

  return {
    workoutId,
    pending,
    states,
    /** What is pending at this moment, for something that took a while. */
    now: () => sets.read().pending,
    save: (set: LoggedSet) => {
      // Whoever goes on logging has not signed out.
      staySignedIn(client);
      sets.save(set);
    },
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
