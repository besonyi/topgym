import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SetInput, SetView, WorkoutView } from '@topgym/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, hasCode, NetworkError, queryKeys } from '../../api';
import { reactToError } from '../../queryClient';
import { useSignInNumber } from '../../signInScope';
import { useUnsavedWork } from '../../unsavedWork';
import { usePerson } from '../auth/Gate';
import { storeWorkout } from './storeWorkout';

/** A set with the id this phone made for it, which makes sending it twice harmless. */
export type LoggedSet = SetInput & { id: string };

/** A set that the API is not known to have as it is here. */
export interface PendingSet {
  set: LoggedSet;
  /** It is to be deleted; `set` is what it was. */
  deleted: boolean;
  state: 'saving' | 'failed';
  /** Why the last try failed, also while it is tried again. */
  error?: unknown;
}

export type SetStates = Record<string, 'saving' | 'saved' | 'failed'>;

interface Snapshot {
  pending: PendingSet[];
  states: SetStates;
}

/**
 * The sets of one workout on their way to the API. Everything goes through one queue, one request
 * after another: so no older answer overwrites a newer one, a delete waits for its set to be saved,
 * and a change of the exercises waits for the sets logged before it.
 */
export class PendingSets {
  private readonly sets = new Map<string, PendingSet>();
  private readonly saved = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private snapshot: Snapshot = { pending: [], states: {} };
  private queue: Promise<unknown> = Promise.resolve();
  private isSending = false;
  /** The connection came back while a request was still waiting for the old one. */
  private tryAgain = false;
  private signIn?: number;

  /** `send` stores the API's answer before it resolves. */
  constructor(private readonly send: (pending: PendingSet) => Promise<void>) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** The same object until something changes. */
  readonly read = (): Snapshot => this.snapshot;

  get states(): SetStates {
    return this.snapshot.states;
  }
  get isEmpty(): boolean {
    return this.sets.size === 0;
  }

  save(set: LoggedSet): void {
    this.enqueue({ set, deleted: false, state: 'saving', error: this.sets.get(set.id)?.error });
  }

  remove(set: LoggedSet): void {
    this.enqueue({ set, deleted: true, state: 'saving' });
  }

  retry(id: string): void {
    const pending = this.sets.get(id);
    if (pending?.state === 'failed') this.enqueue({ ...pending, state: 'saving' });
  }

  retryAll(): void {
    this.tryAgain = this.isSending;
    for (const id of [...this.sets.keys()]) this.retry(id);
  }

  /** Forgets sets that the API cannot have: their exercise is gone, or the whole workout. */
  drop(isDropped: (set: LoggedSet) => boolean): void {
    for (const { set } of [...this.sets.values()]) if (isDropped(set)) this.sets.delete(set.id);
    this.changed();
  }

  /** Runs any other change of the workout once everything before it was sent. */
  run<Result>(change: () => Promise<Result>): Promise<Result> {
    const result = this.queue.then(change);
    this.queue = result.catch(() => {});
    return result;
  }

  /**
   * The workout is open. Sends again what failed; under another sign-in also what was on its way,
   * because requests of one that ended never settle.
   */
  resume(signIn: number): void {
    if (this.signIn !== undefined && signIn !== this.signIn) {
      this.queue = Promise.resolve();
      this.isSending = false;
      for (const pending of [...this.sets.values()]) if (pending.state === 'saving') this.enqueue(pending);
    }
    this.signIn = signIn;
    this.retryAll();
  }

  private enqueue(pending: PendingSet): void {
    const { id } = pending.set;
    this.sets.set(id, pending);
    this.saved.delete(id);
    this.changed();
    void this.run(() => this.sendNewest(id));
  }

  private async sendNewest(id: string): Promise<void> {
    const pending = this.sets.get(id);
    // Sent already with a request before this one, or given up.
    if (pending?.state !== 'saving') return;
    this.isSending = true;
    this.tryAgain = false;
    try {
      await this.send(pending);
      // One that was changed meanwhile has another request waiting.
      if (this.sets.get(id) === pending) {
        this.sets.delete(id);
        if (!pending.deleted) this.saved.add(id);
      }
    } catch (error) {
      this.failed(pending, error);
    } finally {
      this.isSending = false;
    }
    this.changed();
    if (this.tryAgain) this.retryAll();
  }

  /** Without a connection, those that wait would each only wait for the same. */
  private failed(failed: PendingSet, error: unknown): void {
    for (const pending of [...this.sets.values()]) {
      const isLost = error instanceof NetworkError && pending.state === 'saving';
      if (isLost || pending === failed) this.sets.set(pending.set.id, { ...pending, state: 'failed', error });
    }
  }

  private changed(): void {
    const pending = [...this.sets.values()];
    const states: SetStates = {};
    for (const id of this.saved) states[id] = 'saved';
    for (const { set, state } of pending) states[set.id] = state;
    this.snapshot = { pending, states };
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
      void client.invalidateQueries({ queryKey: queryKeys.currentWorkout });
    }
    reactToError(client, error);
    throw error;
  }
}

/**
 * The sets of a workout that are not saved yet, and how to save them. They outlive the screen for as
 * long as the app is open, and are sent again when the workout is opened, the connection returns or
 * the page becomes visible.
 */
export function usePendingSets(workoutId: string) {
  const client = useQueryClient();
  const { id: personId } = usePerson();
  const [left, keep] = useUnsavedWork<PendingSets>(`sets/${personId}/${workoutId}`);
  const [sets] = useState(() => {
    if (left) return left;
    const created = new PendingSets((pending) => sendSet(client, workoutId, pending));
    // For good, not only while the screen is there: an answer can come after someone left it.
    created.subscribe(() => keep(created.isEmpty ? undefined : created));
    return created;
  });
  const { pending, states } = useSyncExternalStore(sets.subscribe, sets.read);
  const signIn = useSignInNumber();

  useEffect(() => sets.resume(signIn), [sets, signIn]);
  useEffect(() => {
    const online = () => sets.retryAll();
    const visible = () => document.visibilityState === 'visible' && sets.retryAll();
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [sets]);

  return {
    pending,
    states,
    save: (set: LoggedSet) => sets.save(set),
    remove: (set: LoggedSet) => sets.remove(set),
    retry: (id: string) => sets.retry(id),
    retryAll: () => sets.retryAll(),
    drop: (isDropped: (set: LoggedSet) => boolean) => sets.drop(isDropped),
    run: <Result,>(change: () => Promise<Result>) => sets.run(change),
    /** What is unsaved at this moment, for a change that waited in the queue. */
    isEmpty: () => sets.isEmpty,
  };
}
export type Saving = ReturnType<typeof usePendingSets>;

// What the workout looks like with them

/** Whether the exercise of a set is no longer where it was logged, so that it cannot be saved there. */
export function strayOf({ blocks }: Pick<WorkoutView, 'blocks'>, { set, deleted }: PendingSet): boolean {
  return !deleted && blocks.find(({ id }) => id === set.blockId)?.exerciseId !== set.exerciseId;
}

/** The workout as it will be once everything is saved. A stray is in none of its exercises. */
export function withPending(workout: WorkoutView, pending: PendingSet[]): WorkoutView {
  if (pending.length === 0) return workout;
  const mine = pending.filter((one) => !strayOf(workout, one));
  return {
    ...workout,
    blocks: workout.blocks.map((block) => {
      const own = mine.filter(({ set }) => set.blockId === block.id);
      if (own.length === 0) return block;
      const before = new Map(block.sets.map((set) => [set.id, set]));
      const sets = block.sets.filter(({ id }) => !own.some(({ set }) => set.id === id));
      for (const { set, deleted } of own) {
        if (!deleted) sets.push(toView(set, before.get(set.id)));
      }
      return { ...block, sets: sets.sort((a, b) => a.position - b.position) };
    }),
  };
}

const toView = ({ blockId: _blockId, exerciseId: _exerciseId, ...set }: LoggedSet, before?: SetView): SetView => ({
  ...set,
  // One that is new was logged just now, later than all the others.
  loggedAt: before?.loggedAt ?? '9999',
});
