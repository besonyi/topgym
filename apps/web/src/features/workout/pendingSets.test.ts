import type { SetInput } from '@topgym/shared';
import { ApiError, NetworkError } from '../../api';
import { reps, workout, workoutBlock } from '../../test/fixtures';
import { PendingSets, strayOf, withPending, type PendingSet } from './pendingSets';

const set = (id: string, more: Partial<SetInput> = {}) => ({
  id,
  blockId: 'b',
  exerciseId: 'barbell-bench-press',
  position: 0,
  reps: 8,
  seconds: null,
  weightG: 60_000,
  warmUp: false,
  ...more,
});

/** Requests that are answered one by one. */
function start() {
  const asked: { pending: PendingSet; answer: () => void; fail: (error: unknown) => void }[] = [];
  const queue = new PendingSets(
    (pending) => new Promise<void>((answer, fail) => asked.push({ pending, answer, fail })),
  );
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  const answer = async (at: number) => (asked[at].answer(), settled());
  const fail = async (at: number, error: unknown = new NetworkError()) => (asked[at].fail(error), settled());
  return { asked, queue, settled, answer, fail };
}

describe('saving sets', () => {
  it('knows a set as saving, then as saved, and then has nothing left to keep', async () => {
    const { queue, answer, settled } = start();
    queue.save(set('1'));
    await settled();
    expect(queue.states).toEqual({ 1: 'saving' });
    expect(queue.isEmpty).toBe(false);
    await answer(0);
    expect(queue.states).toEqual({ 1: 'saved' });
    expect(queue.isEmpty).toBe(true);
  });

  it('sends a change of a set only after the answer to the one before, and only the newest', async () => {
    const { asked, queue, answer, settled } = start();
    queue.save(set('1'));
    await settled();
    queue.save(set('1', { reps: 9 }));
    queue.save(set('1', { reps: 10 }));
    await settled();
    expect(asked).toHaveLength(1);
    await answer(0);
    expect(queue.states).toEqual({ 1: 'saving' });
    expect(asked.map(({ pending }) => pending.set.reps)).toEqual([8, 10]);
    await answer(1);
    expect(asked).toHaveLength(2);
    expect(queue.states).toEqual({ 1: 'saved' });
  });

  it('deletes a set only after its saving was answered', async () => {
    const { asked, queue, answer, settled } = start();
    queue.save(set('1'));
    await settled();
    queue.remove(set('1'));
    await settled();
    expect(asked).toHaveLength(1);
    await answer(0);
    expect(asked[1].pending.deleted).toBe(true);
    await answer(1);
    expect(queue.isEmpty).toBe(true);
  });

  it('keeps a set that failed until it is sent again, with the same id', async () => {
    const { asked, queue, answer, fail, settled } = start();
    queue.save(set('1'));
    await settled();
    await fail(0);
    expect(queue.states).toEqual({ 1: 'failed' });
    queue.retry('1');
    await settled();
    expect(asked[1].pending.set).toEqual(set('1'));
    await answer(1);
    expect(queue.isEmpty).toBe(true);
  });

  it('gives up on all that wait when there is no connection, and on none else for a refusal', async () => {
    const { asked, queue, fail, settled } = start();
    for (const id of ['1', '2', '3']) queue.save(set(id));
    await settled();
    await fail(0, new ApiError(400, 'validation'));
    expect(queue.states).toEqual({ 1: 'failed', 2: 'saving', 3: 'saving' });
    await fail(1);
    expect(queue.states).toEqual({ 1: 'failed', 2: 'failed', 3: 'failed' });
    expect(asked).toHaveLength(2);
    queue.retryAll();
    await settled();
    expect(queue.states).toEqual({ 1: 'saving', 2: 'saving', 3: 'saving' });
  });

  it('tries once more after a request that was dead before the connection came back', async () => {
    const { asked, queue, fail, settled } = start();
    queue.save(set('1'));
    await settled();
    queue.reconnected();
    await fail(0);
    expect(asked).toHaveLength(2);
    await fail(1);
    expect(asked).toHaveLength(2);
    expect(queue.states).toEqual({ 1: 'failed' });
  });

  it('makes other changes of the workout wait for the sets before them', async () => {
    const { queue, answer, settled } = start();
    const change = vi.fn(async () => 'done');
    queue.save(set('1'));
    const result = queue.run(change);
    await settled();
    expect(change).not.toHaveBeenCalled();
    await answer(0);
    expect(await result).toBe('done');
  });

  it('sends all again under a new sign-in, whose requests before never settle', async () => {
    const { asked, queue, answer, settled } = start();
    queue.resume(1);
    queue.save(set('1'));
    queue.save(set('2'));
    await settled();
    queue.resume(1);
    await settled();
    expect(asked).toHaveLength(1);
    queue.resume(3);
    await settled();
    expect(asked.map(({ pending }) => pending.set.id)).toEqual(['1', '1']);
    await answer(1);
    await answer(2);
    expect(queue.isEmpty).toBe(true);
  });
});

describe('a workout with sets that are not saved', () => {
  const today = workout({
    blocks: [
      workoutBlock('barbell-bench-press', reps(3, 8, 12, 60_000), {
        id: 'b',
        sets: [{ ...set('1'), loggedAt: '2026-12-23T17:10:00.000Z' }],
      }),
    ],
  });
  const pending = (more: Partial<PendingSet>): PendingSet => ({ set: set('2', { position: 1 }), deleted: false, state: 'saving', isStored: true, ...more });
  const repsIn = (all: PendingSet[]) => withPending(today, all).blocks[0].sets.map((one) => one.reps);

  it('shows them as they will be', () => {
    expect(repsIn([pending({})])).toEqual([8, 8]);
    expect(repsIn([pending({ set: set('1', { reps: 11 }) })])).toEqual([11]);
    expect(repsIn([pending({ set: set('1'), deleted: true })])).toEqual([]);
  });

  it('never shows one under another exercise, or in no block', () => {
    const swapped = pending({ set: set('2', { exerciseId: 'plank' }) });
    const gone = pending({ set: set('2', { blockId: 'gone' }) });
    expect(repsIn([swapped, gone])).toEqual([8]);
    expect([swapped, gone, pending({})].map((one) => strayOf(today, one))).toEqual([true, true, false]);
  });
});
