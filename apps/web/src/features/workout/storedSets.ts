import { setInputSchema } from '@topgym/shared';
import type { PendingSet } from './pendingSets';

/** What is stored of a set that is not saved: its fields, and whether it is to be deleted. */
export type StoredSet = Pick<PendingSet, 'set' | 'deleted'>;

/** Keeps the unsaved sets of one workout for when the phone closes the app. */
export interface SetStore {
  write(stored: StoredSet): void;
  /** The API has it like this now. A newer version, perhaps of another tab, stays. */
  saved(stored: StoredSet): void;
  forget(setId: string): void;
}

const PREFIX = 'topgym/unsaved-set/';
const idSchema = setInputSchema.shape.blockId;

// One entry for each set, so that two tabs never overwrite each other's.
const keyOf = (personId: string, workoutId: string, setId: string) => `${PREFIX}${personId}/${workoutId}/${setId}`;

/** A phone can refuse storage, or have none left. Then the sets are in memory only, as is everything else. */
function trying<Result>(use: () => Result): Result | undefined {
  try {
    return use();
  } catch {
    return undefined;
  }
}

/** Only the fields of a set, whatever else the object carries. */
function textOf({ set, deleted }: StoredSet): string {
  const { id, blockId, exerciseId, position, reps, seconds, weightG, warmUp } = set;
  return JSON.stringify({ set: { id, blockId, exerciseId, position, reps, seconds, weightG, warmUp }, deleted });
}

const storedKeys = (prefix = PREFIX): string[] =>
  trying(() =>
    Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at) ?? '').filter((key) =>
      key.startsWith(prefix),
    ),
  ) ?? [];

const remove = (key: string) => trying(() => localStorage.removeItem(key));

export function storeFor(personId: string, workoutId: string): SetStore {
  const key = (setId: string) => keyOf(personId, workoutId, setId);
  return {
    write: (stored) => {
      const at = key(stored.set.id);
      try {
        localStorage.setItem(at, textOf(stored));
      } catch {
        // Better none than an older version, which would be sent over the newer one later.
        remove(at);
      }
    },
    saved: (stored) => {
      const at = key(stored.set.id);
      if (trying(() => localStorage.getItem(at)) === textOf(stored)) remove(at);
    },
    forget: (setId) => void remove(key(setId)),
  };
}

/** What this person left unsaved here, in the order of the sets. Whatever does not fit is ignored. */
export function storedSetsOf(personId: string): (StoredSet & { workoutId: string })[] {
  const found = storedKeys(`${PREFIX}${personId}/`).flatMap((key) => {
    const [workoutId, setId] = key.slice(PREFIX.length).split('/').slice(1);
    const content = trying(() => JSON.parse(localStorage.getItem(key) ?? '') as Partial<StoredSet> | null);
    const set = setInputSchema.safeParse(content?.set);
    const fits = idSchema.safeParse(workoutId).success && idSchema.safeParse(setId).success;
    if (!fits || !set.success || content?.set?.id !== setId || typeof content.deleted !== 'boolean') return [];
    return [{ workoutId, set: { id: setId, ...set.data }, deleted: content.deleted }];
  });
  return found.sort((a, b) => a.set.position - b.set.position);
}

/** Forgets what anyone else left here, or everyone when there is nobody to keep it for. */
export function keepOnlySetsOf(personId: string | undefined): void {
  for (const key of storedKeys()) {
    if (personId === undefined || !key.startsWith(`${PREFIX}${personId}/`)) remove(key);
  }
}
