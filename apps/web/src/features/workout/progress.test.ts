import { doneSet, reps, workout, workoutBlock } from '../../test/fixtures';
import { firstBlock, nextOpenBlock, nextPosition, setsLeft } from './progress';

const sets = (count: number, minute = 10) =>
  Array.from({ length: count }, (_, at) =>
    doneSet(`${minute}-${at}`, 8, 60_000, { position: at, loggedAt: `2026-12-23T17:${minute}:0${at}.000Z` }),
  );
const block = (id: string, done = 0, target = reps(3, 8, 12, 60_000), minute?: number) =>
  workoutBlock(id, target, { id, sets: sets(done, minute) });

describe('which exercise comes up', () => {
  it('is the first one in a new workout', () => {
    expect(firstBlock(workout({ blocks: [block('a'), block('b')] }))?.id).toBe('a');
    expect(firstBlock(workout())).toBeUndefined();
  });

  it('is the one of the latest set, or the next one if that is done', () => {
    expect(firstBlock(workout({ blocks: [block('a'), block('b', 1), block('c')] }))?.id).toBe('b');
    expect(firstBlock(workout({ blocks: [block('a'), block('b', 3), block('c')] }))?.id).toBe('c');
    expect(firstBlock(workout({ blocks: [block('a', 1, undefined, 20), block('b', 1)] }))?.id).toBe('a');
  });

  it('stays at the last one done when all are', () => {
    expect(firstBlock(workout({ blocks: [block('a', 3), block('b', 3, undefined, 20)] }))?.id).toBe('b');
  });

  it('goes back to one that was left out', () => {
    const { blocks } = workout({ blocks: [block('a'), block('b', 3), block('c', 3)] });
    expect(nextOpenBlock(blocks, 'c')?.id).toBe('a');
  });

  it('counts one without a target as open until it has a set', () => {
    const added = (done: number) => workoutBlock('x', null, { id: 'x', sets: sets(done) });
    expect(nextOpenBlock([block('a', 3), added(0)], 'a')?.id).toBe('x');
    expect(nextOpenBlock([block('a', 3), added(1)], 'a')).toBeUndefined();
  });
});

describe('sets', () => {
  it('are counted without warm-ups', () => {
    const half = block('a', 1);
    half.sets.push(doneSet('w', 5, 20_000, { warmUp: true }));
    expect(setsLeft(workout({ blocks: [half, block('b', 4), workoutBlock('x', null)] }))).toBe(2);
  });

  it('go after the last one, also when one in between was deleted', () => {
    expect(nextPosition(block('a'))).toBe(0);
    const { sets: done } = block('a', 3);
    expect(nextPosition({ ...block('a'), sets: [done[0], done[2]] })).toBe(3);
  });
});
