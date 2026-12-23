import type { PlannedBlockView, ProgramView, TargetValues } from '@topgym/shared';
import { DUMBBELL_ROW, EXERCISES, PULL_UP, plannedBlock, plannedWorkout, program, reps } from '../../test/fixtures';
import {
  addPlannedWorkout,
  contentsOf,
  copyPlannedWorkout,
  daysSharing,
  draftOf,
  duplicates,
  isChanged,
  moveBlock,
  movePlannedWorkout,
  newBlock,
  newDraft,
  putBlock,
  removeBlock,
  removePlannedWorkout,
  renamePlannedWorkout,
  sameContents,
  sharesTarget,
  type Draft,
  type DraftBlock,
} from './draft';

const [bench, plank] = EXERCISES;

const at = (draft: Draft, day: number, index = 0): DraftBlock => draft.plannedWorkouts[day].blocks[index];
const weights = (draft: Draft) =>
  draft.plannedWorkouts.flatMap(({ blocks }) => blocks.map(({ values }) => values.weightG));
const names = (draft: Draft) => draft.plannedWorkouts.map(({ name }) => name);
/** Puts a block back with other values. */
const change = (draft: Draft, day: number, more: Partial<DraftBlock>, values: Partial<TargetValues> = {}) => {
  const block = at(draft, day);
  const changed = { ...block, ...more, values: { ...block.values, ...values } as TargetValues };
  return putBlock(draft, draft.plannedWorkouts[day].key, changed);
};
const add = (draft: Draft, day: number, exercise = bench) =>
  putBlock(draft, draft.plannedWorkouts[day].key, newBlock(draft, exercise));

/** A saved program with one bench block per day, each with its target. */
const saved = (...days: Array<{ target: string; values?: TargetValues }>): ProgramView =>
  program({
    plannedWorkouts: days.map(({ target, values = reps(3, 8, 12, 60_000) }, index) => {
      const block: PlannedBlockView = { ...plannedBlock(bench.id, values), id: `block-${index}`, targetId: target };
      return plannedWorkout(`day-${index}`, 'ABCD'[index], [block]);
    }),
  });

describe('a new draft', () => {
  it('has 8 weeks and one empty planned workout', () => {
    expect(contentsOf(newDraft('Day A'))).toEqual({
      name: '',
      weeks: 8,
      plannedWorkouts: [{ name: 'Day A', blocks: [] }],
    });
  });

  it('gives a picked exercise the usual target', () => {
    const draft = newDraft('Day A');
    expect(newBlock(draft, DUMBBELL_ROW)).toMatchObject({
      exerciseId: 'dumbbell-row',
      restSeconds: 90,
      rule: 'reps_then_weight',
      stepG: 1000,
      values: { kind: 'reps', sets: 3, repsLow: 8, repsHigh: 12, weightG: null },
    });
    expect(newBlock(draft, bench).stepG).toBe(2500);
    expect(newBlock(draft, plank).values).toEqual({ kind: 'hold', sets: 3, seconds: 30, weightG: null });
  });
});

describe('planned workouts', () => {
  const three = () => ['Day B', 'Day C'].reduce(addPlannedWorkout, add(newDraft('Day A'), 0));

  it('can be added, renamed, moved and removed', () => {
    const draft = three();
    expect(names(draft)).toEqual(['Day A', 'Day B', 'Day C']);
    expect(names(movePlannedWorkout(draft, 0, 2))).toEqual(['Day B', 'Day C', 'Day A']);
    expect(names(movePlannedWorkout(draft, 2, 1))).toEqual(['Day A', 'Day C', 'Day B']);
    expect(names(removePlannedWorkout(draft, draft.plannedWorkouts[1].key))).toEqual(['Day A', 'Day C']);
    expect(names(renamePlannedWorkout(draft, draft.plannedWorkouts[1].key, 'Legs'))).toEqual(['Day A', 'Legs', 'Day C']);
    expect(names(draft)).toEqual(['Day A', 'Day B', 'Day C']);
  });

  it('are copied right after themselves, with new blocks that share the targets', () => {
    const before = draftOf(saved({ target: 't1' }, { target: 't2', values: reps(5, 5, 5, 80_000) }));
    const after = copyPlannedWorkout(before, 'day-0', 'A copy');
    expect(names(after)).toEqual(['A', 'A copy', 'B']);
    const [first, copy] = after.plannedWorkouts;
    expect([copy.id, copy.blocks[0].id]).toEqual([undefined, undefined]);
    expect(copy.blocks[0].key).not.toBe(first.blocks[0].key);
    expect(sharesTarget(after, copy.blocks[0])).toBe(true);
    expect(daysSharing(after, copy.blocks[0])).toEqual(['A']);
  });
});

describe('blocks', () => {
  it('can be moved in their planned workout and removed', () => {
    const draft = add(add(newDraft('Day A'), 0), 0, PULL_UP);
    const ids = (d: Draft) => d.plannedWorkouts[0].blocks.map(({ exerciseId }) => exerciseId);
    expect(ids(moveBlock(draft, draft.plannedWorkouts[0].key, 1, 0))).toEqual([PULL_UP.id, bench.id]);
    expect(ids(removeBlock(draft, at(draft, 0).key))).toEqual([PULL_UP.id]);
  });
});

describe('sharing a target', () => {
  it('follows exercise, rule and scheme in a new program', () => {
    let draft = add(add(addPlannedWorkout(newDraft('Day A'), 'Day B'), 0), 1);
    expect(sharesTarget(draft, at(draft, 0))).toBe(true);
    expect(daysSharing(draft, at(draft, 0))).toEqual(['Day B']);
    draft = change(draft, 1, {}, { sets: 4 });
    expect(sharesTarget(draft, at(draft, 0))).toBe(false);
    expect(daysSharing(draft, at(draft, 0))).toEqual([]);
  });

  it('changes step and weight on every block of the target', () => {
    const before = draftOf(saved({ target: 't1' }, { target: 't1' }, { target: 't2', values: reps(5, 5, 5, 80_000) }));
    const after = change(before, 1, { stepG: 5000 }, { weightG: 65_000 });
    expect(weights(after)).toEqual([65_000, 65_000, 80_000]);
    expect(after.plannedWorkouts.map(({ blocks }) => blocks[0].stepG)).toEqual([5000, 5000, 2500]);
    expect(weights(change(before, 0, {}, { weightG: null }))).toEqual([null, null, 80_000]);
  });

  it('ends for a block with other sets, reps or rule, and the others stay', () => {
    const before = draftOf(saved({ target: 't1' }, { target: 't1' }, { target: 't1' }));
    const after = change(before, 1, {}, { repsHigh: 10, weightG: 50_000 } as Partial<TargetValues>);
    expect(weights(after)).toEqual([60_000, 50_000, 60_000]);
    expect(daysSharing(after, at(after, 0))).toEqual(['C']);
    expect(sharesTarget(after, at(after, 1))).toBe(false);
    // And begins again when it is changed back.
    const back = change(after, 1, {}, { repsHigh: 12, weightG: 60_000 } as Partial<TargetValues>);
    expect(daysSharing(back, at(back, 1))).toEqual(['A', 'C']);
  });

  it('is not begun by targets that only became equal', () => {
    const draft = draftOf(saved({ target: 't1' }, { target: 't2', values: reps(3, 8, 12, 50_000) }));
    expect(sharesTarget(draft, at(draft, 0))).toBe(false);
    expect(weights(change(draft, 0, {}, { weightG: 70_000 }))).toEqual([70_000, 50_000]);
  });

  it('gives a block that is added the weight and step of the target it joins', () => {
    const view = saved({ target: 't1' });
    view.plannedWorkouts[0].blocks[0].stepG = 5000;
    const draft = addPlannedWorkout(draftOf(view), 'B');
    expect(newBlock(draft, bench)).toMatchObject({ stepG: 5000, values: { weightG: 60_000 } });
  });

  it('keeps what a block shows true to what is saved, whichever target comes first', () => {
    const equal = saved({ target: 't1' }, { target: 't2', values: reps(3, 8, 12, 50_000) });
    const joined = add(addPlannedWorkout(draftOf(equal), 'C'), 2);
    expect(weights(joined)).toEqual([60_000, 50_000, 60_000]);
    // The API gives a new block the first target like it, which is now the other one.
    expect(weights(movePlannedWorkout(joined, 1, 0))).toEqual([50_000, 60_000, 50_000]);
  });

  it('finds the same target twice in one planned workout', () => {
    const draft = add(add(newDraft('Day A'), 0), 0);
    expect(duplicates(draft)).toEqual(new Set(draft.plannedWorkouts[0].blocks.map(({ key }) => key)));
    const view = saved({ target: 't1' });
    view.plannedWorkouts[0].blocks.push({ ...view.plannedWorkouts[0].blocks[0], id: 'other', targetId: 't2' });
    expect(duplicates(draftOf(view)).size).toBe(0);
  });
});

describe('what is sent', () => {
  it('holds the ids of what was saved and nothing the API does not know', () => {
    const view = saved({ target: 't1' });
    const { id: _id, targetId: _targetId, missCount: _missCount, ...block } = view.plannedWorkouts[0].blocks[0];
    expect(contentsOf(add(draftOf(view), 0, PULL_UP))).toEqual({
      name: 'Winter strength',
      weeks: 8,
      plannedWorkouts: [
        { id: 'day-0', name: 'A', blocks: [{ id: 'block-0', ...block }, expect.not.objectContaining({ key: expect.anything() })] },
      ],
    });
  });

  it('is the same as a program with other ids and another order of fields', () => {
    const view = saved({ target: 't1' });
    const other = structuredClone(view);
    other.plannedWorkouts[0].id = 'else';
    other.plannedWorkouts[0].blocks[0].values = { weightG: 60_000, repsHigh: 12, repsLow: 8, sets: 3, kind: 'reps' };
    expect(sameContents(view, other)).toBe(true);
    other.plannedWorkouts[0].blocks[0].restSeconds = 60;
    expect(sameContents(view, other)).toBe(false);
  });

  it('is unchanged when a change was taken back', () => {
    const before = draftOf(saved({ target: 't1' }, { target: 't1' }));
    const moved = movePlannedWorkout(before, 0, 1);
    expect(isChanged(moved, before)).toBe(true);
    expect(isChanged(movePlannedWorkout(moved, 0, 1), before)).toBe(false);
  });
});
