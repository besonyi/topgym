import { createContext, use, useCallback, useState, type ReactNode } from 'react';
import { keepOnlySetsOf } from './features/workout/storedSets';

/**
 * What a screen could not save yet, for when that screen goes because the sign-in ended. It is in
 * memory only, and belongs to one person at a time. Unsaved sets are stored on the phone as well,
 * and forgotten at the same moments.
 */
export class UnsavedWork {
  private owner?: string;
  private readonly work = new Map<string, unknown>();

  /** Someone signed in. What anyone else left is gone for good, also when they come back. */
  openFor(personId: string): void {
    // The first one after the app was opened may have left sets here before.
    if (personId !== this.owner) this.work.clear();
    keepOnlySetsOf(personId);
    this.owner = personId;
  }

  forget(): void {
    this.work.clear();
    keepOnlySetsOf(undefined);
  }

  read(key: string): unknown {
    return this.work.get(key);
  }

  write(key: string, work: unknown): void {
    if (work === undefined) this.work.delete(key);
    else this.work.set(key, work);
  }
}

const StoreContext = createContext<UnsavedWork | null>(null);

/** Above the router, so that it outlives every screen. */
export function UnsavedWorkProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new UnsavedWork());
  return <StoreContext value={store}>{children}</StoreContext>;
}

/** For signing in and out; screens use `useUnsavedWork`. */
export function useUnsavedStore(): UnsavedWork {
  const store = use(StoreContext);
  if (!store) throw new Error('There is no UnsavedWorkProvider');
  return store;
}

/**
 * The work this person left here when their sign-in ended, if any, and a function to keep what is
 * unsaved now. Call that on every change, and with undefined as soon as nothing is unsaved any more:
 * it was saved, undone or given up. `key` says what it is work on, like `program/<id>`.
 */
export function useUnsavedWork<Work>(key: string): [left: Work | undefined, keep: (work: Work | undefined) => void] {
  const store = useUnsavedStore();
  const [left] = useState(() => store.read(key) as Work | undefined);
  const keep = useCallback((work: Work | undefined) => store.write(key, work), [store, key]);
  return [left, keep];
}
