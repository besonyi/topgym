import type { LoggedSet } from './pendingSets';
import { keepOnlySetsOf, storedSetsOf, storeFor } from './storedSets';

const MARA = 'c1f0a2de-0c86-4a53-9d2b-3a2f6f1f7a01';
const IVO = 'c1f0a2de-0c86-4a53-9d2b-3a2f6f1f7a02';
const WORKOUT = 'a7a1b0de-52b4-4dd5-8f0e-9b1f0c1d2e01';
const idOf = (at: number) => `0b9f4c1e-7a53-4c7e-8a5d-00000000000${at}`;
const set = (at: number, more: Partial<LoggedSet> = {}): LoggedSet => ({
  id: idOf(at),
  blockId: 'd4c3b2a1-1111-4222-8333-444455556666',
  exerciseId: 'barbell-bench-press',
  position: at,
  reps: 8,
  seconds: null,
  weightG: 60_000,
  warmUp: false,
  ...more,
});
const only = () => Object.keys(localStorage)[0];

afterEach(() => vi.restoreAllMocks());

it('gives back what was stored, by place, and only to the same person', () => {
  const store = storeFor(MARA, WORKOUT);
  store.write({ set: set(2), deleted: false });
  store.write({ set: set(1), deleted: true });
  expect(storedSetsOf(MARA)).toEqual([
    { workoutId: WORKOUT, set: set(1), deleted: true },
    { workoutId: WORKOUT, set: set(2), deleted: false },
  ]);
  expect(storedSetsOf(IVO)).toEqual([]);
});

it('stores nothing but the fields of the set', () => {
  const more = { loggedAt: '2026-12-23', name: 'Barbell Bench Press' } as Partial<LoggedSet>;
  storeFor(MARA, WORKOUT).write({ set: set(1, more), deleted: false });
  expect(JSON.parse(localStorage.getItem(only())!)).toEqual({ set: set(1), deleted: false });
});

it('removes a saved set only while no newer one is stored in its place', () => {
  const store = storeFor(MARA, WORKOUT);
  // Another tab has changed it since.
  store.write({ set: set(1, { reps: 9 }), deleted: false });
  store.saved({ set: set(1), deleted: false });
  expect(storedSetsOf(MARA)).toHaveLength(1);
  store.saved({ set: set(1, { reps: 9 }), deleted: false });
  expect(localStorage).toHaveLength(0);
});

it.each([
  ['no JSON', '{"set":'],
  ['something else', 'null'],
  ['a missing field', JSON.stringify({ set: { ...set(1), weightG: undefined }, deleted: false })],
  ['a value out of range', JSON.stringify({ set: set(1, { reps: -3 }), deleted: false })],
  ['another set', JSON.stringify({ set: set(2), deleted: false })],
])('ignores %s, and keeps the rest', (_what, content) => {
  const store = storeFor(MARA, WORKOUT);
  store.write({ set: set(1), deleted: false });
  localStorage.setItem(only(), content);
  store.write({ set: set(3), deleted: false });
  expect(storedSetsOf(MARA).map((one) => one.set.id)).toEqual([idOf(3)]);
});

it('forgets everyone else, or everyone, and nothing that is not its own', () => {
  localStorage.setItem('other', 'x');
  storeFor(MARA, WORKOUT).write({ set: set(1), deleted: false });
  storeFor(IVO, WORKOUT).write({ set: set(2), deleted: false });
  keepOnlySetsOf(IVO);
  expect(storedSetsOf(MARA)).toEqual([]);
  expect(storedSetsOf(IVO)).toHaveLength(1);
  keepOnlySetsOf(undefined);
  expect(storedSetsOf(IVO)).toEqual([]);
  expect(localStorage.getItem('other')).toBe('x');
});

it('does not leave an older version behind when the newer one does not fit any more', () => {
  const store = storeFor(MARA, WORKOUT);
  store.write({ set: set(1), deleted: false });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  store.write({ set: set(1, { reps: 9 }), deleted: false });
  expect(storedSetsOf(MARA)).toEqual([]);
});

it('goes on without a storage at all', () => {
  vi.stubGlobal('localStorage', undefined);
  const store = storeFor(MARA, WORKOUT);
  store.write({ set: set(1), deleted: false });
  store.saved({ set: set(1), deleted: false });
  store.forget(idOf(1));
  keepOnlySetsOf(MARA);
  expect(storedSetsOf(MARA)).toEqual([]);
});
