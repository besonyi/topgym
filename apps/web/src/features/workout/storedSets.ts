import { setInputSchema } from '@topgym/shared';
import type { PendingSet } from './pendingSets';

/** What is stored of a set that is not saved: its fields, and whether it is to be deleted. */
export type StoredSet = Pick<PendingSet, 'set' | 'deleted'>;

/** Keeps the unsaved sets of one workout for when the phone closes the app. */
export interface SetStore {
  /** Whether the phone took it. */
  write(stored: StoredSet): boolean;
  /**
   * The set as it is stored now: the same object unless another tab changed it, and undefined if
   * that tab saved or gave it up. One that cannot be looked up counts as unchanged.
   */
  newest<Stored extends StoredSet>(stored: Stored): Stored | StoredSet | undefined;
  /** The API has it like this now. A newer version, perhaps of another tab, stays. */
  saved(stored: StoredSet): void;
  forget(setId: string): void;
}

const PREFIX = 'topgym/unsaved-set/';
/** Another one whenever what is stored of a set changes. */
const VERSION = '1';
const idSchema = setInputSchema.shape.blockId;

// One entry for each set, so that two tabs never overwrite each other's.
const keyOf = (personId: string, workoutId: string, setId: string) =>
  `${PREFIX}${VERSION}/${personId}/${workoutId}/${setId}`;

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

/** What `textOf` made of this set, or undefined if it is anything else. */
function parse(text: string, workoutId: string, setId: string): StoredSet | undefined {
  const fits = idSchema.safeParse(workoutId).success && idSchema.safeParse(setId).success;
  const content = trying(() => JSON.parse(text) as Partial<StoredSet> | null);
  const set = setInputSchema.safeParse(content?.set);
  if (!fits || !set.success || content?.set?.id !== setId || typeof content.deleted !== 'boolean') return undefined;
  return { set: { id: setId, ...set.data }, deleted: content.deleted };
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
  const newest: SetStore['newest'] = (stored) => {
    const { id } = stored.set;
    const text = trying(() => localStorage.getItem(key(id)));
    if (text === null) return undefined;
    const found = text === undefined ? undefined : parse(text, workoutId, id);
    return found && textOf(found) !== textOf(stored) ? found : stored;
  };
  return {
    write: (stored) => {
      const at = key(stored.set.id);
      const text = textOf(stored);
      // One that cannot be read again would be removed, and then taken for one that another tab saved.
      const isReadable = parse(text, workoutId, stored.set.id) !== undefined;
      const isWritten = () => isReadable && (trying(() => (localStorage.setItem(at, text), true)) ?? false);
      if (isWritten()) return true;
      // Better none than an older version, which would be sent over the newer one later.
      remove(at);
      return isWritten();
    },
    newest,
    saved: (stored) => {
      if (newest(stored) === stored) remove(key(stored.set.id));
    },
    forget: (setId) => void remove(key(setId)),
  };
}

/** What this person left unsaved here, in the order of the sets. Whatever cannot be read is removed. */
export function storedSetsOf(personId: string): (StoredSet & { workoutId: string })[] {
  const found = storedKeys(`${PREFIX}${VERSION}/${personId}/`).flatMap((key) => {
    const [workoutId, setId] = key.slice(PREFIX.length).split('/').slice(2);
    const text = trying(() => localStorage.getItem(key));
    if (typeof text !== 'string') return [];
    const stored = parse(text, workoutId, setId);
    if (stored) return [{ workoutId, ...stored }];
    remove(key);
    return [];
  });
  return found.sort((a, b) => a.set.position - b.set.position);
}

/**
 * Forgets what anyone else left here, or everyone when there is nobody to keep it for. Sets of this
 * person that another version of the app stored stay for that version.
 */
export function keepOnlySetsOf(personId: string | undefined): void {
  for (const key of storedKeys()) {
    if (personId === undefined || key.slice(PREFIX.length).split('/')[1] !== personId) remove(key);
  }
}
