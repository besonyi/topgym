import { randomUUID } from 'node:crypto';
import type { WorkoutView } from '@topgym/shared';
import { targetChanges } from '../src/db/schema';
import { answer, bench, program, reps, squat, VALIDATION } from './builders';
import { signIn, type Caller } from './helpers';
import {
  activate,
  add,
  aSet,
  current,
  everything,
  finish,
  logAll,
  NOT_FOUND,
  ok,
  programRows,
  put,
  readProgram,
  setUp,
  start,
  swap,
  targetsOf,
  times,
} from './training';

const FIVE = times(5);
const squatAt = (weightG: number | null) => reps(5, 5, 5, weightG);
const target = (weightG: number, missCount = 0) => ({ values: squatAt(weightG), missCount });

const remove = (call: Caller, workoutId: string, setId: string) =>
  call('DELETE', `/api/workouts/${workoutId}/sets/${setId}`);

/** A program of squats over four weeks. */
async function squats() {
  const all = await setUp();
  const { clock, ana } = all;
  const view = await activate(ana, program([[squat(), bench()]], { weeks: 4 }));
  /** Does the next workout with these sets of squats, an hour after the one before. */
  const train = async (sets = FIVE, weightG = 60_000) => {
    const workout = await start(ana, view.id);
    const setIds = await logAll(ana, workout, 0, sets.map((set) => ({ weightG, ...set })));
    // So that a workout without squats can be finished too.
    if (sets.length === 0) await logAll(ana, workout, 1, [{ warmUp: true, weightG: 20_000 }]);
    clock.advance(3600);
    const { workout: finished } = await finish(ana, workout.id);
    return { id: finished.id, blockId: finished.blocks[0].id, setIds };
  };
  const squatTarget = async () => targetsOf(await readProgram(ana, view.id))[0][0];
  /** The squat's line of a workout's summary. */
  const changeOf = async (id: string) => (await finish(ana, id)).changes[0];
  const setWeight = async (weightG: number) => {
    const edited = await readProgram(ana, view.id);
    edited.plannedWorkouts[0].blocks[0].values.weightG = weightG;
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
  };
  return { ...all, view, train, squatTarget, changeOf, setWeight };
}

describe('correcting the latest result', () => {
  it('judges it again from the target before it', async () => {
    const { ana, view, train, squatTarget, changeOf } = await squats();
    const done = await train();
    expect(await squatTarget()).toEqual(target(62_500));
    const before = await readProgram(ana, view.id);

    const corrected = ok<WorkoutView>(await put(ana, done.id, done.setIds[4], aSet(done.blockId, { position: 4, reps: 4 })));

    expect(corrected).toMatchObject({ id: done.id, finishedAt: '2026-12-23T11:00:00.000Z' });
    expect(corrected.blocks[0].sets.map((set) => set.reps)).toEqual([5, 5, 5, 5, 4]);
    expect(await squatTarget()).toEqual(target(60_000, 1));
    expect(await changeOf(done.id)).toEqual({
      exerciseId: 'barbell-squat',
      outcome: 'miss',
      dropped: false,
      before: squatAt(60_000),
      after: squatAt(60_000),
    });
    // The program itself does not move.
    const { week, nextPlannedWorkoutId } = await readProgram(ana, view.id);
    expect([week, nextPlannedWorkoutId]).toEqual([2, before.nextPlannedWorkoutId]);

    ok(await put(ana, done.id, done.setIds[4], aSet(done.blockId, { position: 4, reps: 5 })));
    expect(await squatTarget()).toEqual(target(62_500));
  });

  it('counts a miss once, however often the correction is sent', async () => {
    const { ana, train, squatTarget } = await squats();
    const done = await train();
    const correct = () => put(ana, done.id, done.setIds[0], aSet(done.blockId, { reps: 4 }));
    for (const response of await Promise.all([correct(), correct(), correct()])) ok(response);
    ok(await correct());
    expect(await squatTarget()).toEqual(target(60_000, 1));
  });

  it('starts from the misses there were before it', async () => {
    const { ana, train, squatTarget, changeOf } = await squats();
    await train(times(4));
    await train(times(4));
    const third = await train();
    expect(await squatTarget()).toEqual(target(62_500));
    ok(await remove(ana, third.id, third.setIds[0]));
    // 54 kg, rounded down to a step.
    expect(await squatTarget()).toEqual(target(52_500));
    expect(await changeOf(third.id)).toMatchObject({ outcome: 'miss', dropped: true, after: squatAt(52_500) });
  });

  it('takes an added set', async () => {
    const { clock, ana, train, squatTarget, changeOf } = await squats();
    const done = await train(times(4));
    expect(await squatTarget()).toEqual(target(60_000, 1));
    clock.advance(60);
    const corrected = ok<WorkoutView>(await put(ana, done.id, randomUUID(), aSet(done.blockId, { position: 4 })));
    expect(corrected.blocks[0].sets).toHaveLength(5);
    expect(await squatTarget()).toEqual(target(62_500));
    expect(await changeOf(done.id)).toMatchObject({ outcome: 'hit', after: squatAt(62_500) });
  });

  it('gives a block its first result', async () => {
    const { ana, train, squatTarget, changeOf } = await squats();
    const done = await train([]);
    expect(await changeOf(done.id)).toMatchObject({ outcome: 'none' });
    await logAll(ana, ok(await ana('GET', `/api/workouts/${done.id}`)), 0, FIVE);
    expect(await squatTarget()).toEqual(target(62_500));
    expect(await changeOf(done.id)).toMatchObject({ outcome: 'hit', before: squatAt(60_000), after: squatAt(62_500) });
  });

  it('puts the target back when the last working set goes', async () => {
    const { ana, train, squatTarget, changeOf } = await squats();
    const done = await train();
    ok(await put(ana, done.id, done.setIds[0], aSet(done.blockId, { warmUp: true })));
    expect(await squatTarget()).toEqual(target(60_000, 1));
    for (const setId of done.setIds) ok(await remove(ana, done.id, setId));
    expect(await squatTarget()).toEqual(target(60_000));
    expect(await changeOf(done.id)).toEqual({
      exerciseId: 'barbell-squat',
      outcome: 'none',
      dropped: false,
      before: squatAt(60_000),
      after: squatAt(60_000),
    });
    ok(await put(ana, done.id, randomUUID(), aSet(done.blockId)));
    expect(await squatTarget()).toEqual(target(60_000, 1));
  });

  it('works when later workouts gave no result', async () => {
    const { ana, train, squatTarget } = await squats();
    const done = await train();
    await train([]);
    ok(await remove(ana, done.id, done.setIds[0]));
    expect(await squatTarget()).toEqual(target(60_000, 1));
  });

  it('leaves the other targets and an unchanged program as they were', async () => {
    const { db, ana, train } = await squats();
    const done = await train();
    const before = await programRows(db);
    // Still a hit, so an editor opened before stays usable.
    ok(await put(ana, done.id, done.setIds[0], aSet(done.blockId, { reps: 6 })));
    expect(await programRows(db)).toEqual(before);
  });
});

describe('correcting an older result', () => {
  it('changes history only', async () => {
    const { db, ana, train, squatTarget } = await squats();
    const first = await train();
    const second = await train(FIVE, 62_500);
    const before = [await programRows(db), await db.select().from(targetChanges)];

    const corrected = ok<WorkoutView>(await put(ana, first.id, first.setIds[0], aSet(first.blockId, { reps: 1 })));

    expect(corrected.blocks[0].sets[0].reps).toBe(1);
    expect([await programRows(db), await db.select().from(targetChanges)]).toEqual(before);
    ok(await remove(ana, first.id, first.setIds[1]));
    expect([await programRows(db), await db.select().from(targetChanges)]).toEqual(before);

    // Once the later one has no result any more, this is the latest again.
    for (const setId of second.setIds) ok(await remove(ana, second.id, setId));
    expect(await squatTarget()).toEqual(target(62_500));
    ok(await remove(ana, first.id, first.setIds[2]));
    expect(await squatTarget()).toEqual(target(60_000, 1));
  });

  it('changes history only, also when a later result left the target the same', async () => {
    const { ana, view, clock } = await squats();
    const holds = async () => {
      const workout = await start(ana, view.id);
      const ids = await logAll(ana, workout, 1, times(3, { reps: 9, weightG: 40_000 }));
      clock.advance(60);
      await finish(ana, workout.id);
      return { workout, ids };
    };
    const { workout, ids } = await holds();
    await holds();
    ok(await remove(ana, workout.id, ids[0]));
    const [[, benchTarget]] = targetsOf(await readProgram(ana, view.id));
    expect(benchTarget).toEqual({ values: reps(3, 8, 12, 40_000), missCount: 0 });
  });
});

describe('correcting when the target is no longer what the workout made it', () => {
  it('leaves one that was changed by hand', async () => {
    const { db, ana, train, setWeight, squatTarget } = await squats();
    const done = await train();
    await setWeight(80_000);
    const before = [await programRows(db), await db.select().from(targetChanges)];
    const corrected = ok<WorkoutView>(await remove(ana, done.id, done.setIds[0]));
    expect(corrected.blocks[0].sets).toHaveLength(4);
    expect([await programRows(db), await db.select().from(targetChanges)]).toEqual(before);
    expect(await squatTarget()).toEqual(target(80_000));
  });

  it('leaves one that was changed by hand during or after a workout without a result', async () => {
    const { ana, view, train, setWeight, squatTarget, changeOf } = await squats();
    const workout = await start(ana, view.id);
    const setIds = await logAll(ana, workout, 0, FIVE);
    await setWeight(80_000);
    await finish(ana, workout.id);
    ok(await put(ana, workout.id, setIds[0], aSet(workout.blocks[0].id, { reps: 6 })));
    expect(await squatTarget()).toEqual(target(80_000));
    expect(await changeOf(workout.id)).toMatchObject({ outcome: 'none', before: squatAt(80_000), after: squatAt(80_000) });

    const none = await train([]);
    await setWeight(90_000);
    ok(await put(ana, none.id, randomUUID(), aSet(none.blockId, { weightG: 80_000 })));
    expect(await squatTarget()).toEqual(target(90_000));
  });

  it('changes only history once the target or the program is gone', async () => {
    const { ana, view, train, changeOf } = await squats();
    const done = await train();
    const change = await changeOf(done.id);
    const edited = await readProgram(ana, view.id);
    edited.plannedWorkouts[0].blocks.shift();
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    ok(await remove(ana, done.id, done.setIds[0]));
    expect(await changeOf(done.id)).toEqual(change);
    expect((await ana('DELETE', `/api/programs/${view.id}`)).statusCode).toBe(204);
    const corrected = ok<WorkoutView>(await remove(ana, done.id, done.setIds[1]));
    expect(corrected.blocks[0].sets).toHaveLength(3);
    expect(await changeOf(done.id)).toEqual(change);
  });
});

describe('a correction', () => {
  it('of a swapped or added block changes history only', async () => {
    const { db, ana, view } = await squats();
    const workout = await start(ana, view.id);
    ok(await swap(ana, workout, 0, 'barbell-bench-press'));
    const changed = ok<WorkoutView>(await add(ana, workout.id, 'barbell-squat', 2));
    const [swapped] = await logAll(ana, changed, 0, FIVE);
    const [added] = await logAll(ana, changed, 2, FIVE);
    await finish(ana, workout.id);
    const before = [await programRows(db), await db.select().from(targetChanges)];
    ok(await remove(ana, workout.id, swapped));
    ok(await remove(ana, workout.id, added));
    expect([await programRows(db), await db.select().from(targetChanges)]).toEqual(before);
  });

  it('is checked like any other set', async () => {
    const { db, ana, train } = await squats();
    const { id, blockId, setIds } = await train();
    const { blocks } = ok<WorkoutView>(await ana('GET', `/api/workouts/${id}`));
    const before = await everything(db);
    const refused = [
      [setIds[0], aSet(blockId, { exerciseId: 'barbell-bench-press' }), [409, { error: 'exercise_changed' }]],
      [setIds[0], aSet(blockId, { reps: 1001 }), VALIDATION],
      [setIds[0], aSet(blockId, { weightG: null }), VALIDATION],
      [setIds[0], aSet(blocks[1].id, { exerciseId: 'barbell-bench-press' }), VALIDATION],
      [randomUUID(), aSet(randomUUID()), NOT_FOUND],
    ] as const;
    for (const [setId, body, expected] of refused) {
      expect(answer(await put(ana, id, setId, body))).toEqual(expected);
    }
    // A set that is not there counts as deleted already.
    ok(await remove(ana, id, randomUUID()));
    expect(await everything(db)).toEqual(before);
  });

  it("cannot reach another person's workout", async () => {
    const { app, db, ana, train } = await squats();
    const { id, blockId, setIds } = await train();
    const bob = await signIn(app, 'bob');
    const own = await start(bob);
    const { blocks } = ok<WorkoutView>(await add(bob, own.id, 'barbell-squat'));
    ok(await put(bob, own.id, randomUUID(), aSet(blocks[0].id)));
    const { workout: his } = await finish(bob, own.id);
    const before = await everything(db);
    for (const workoutId of [id, own.id]) {
      expect(answer(await put(bob, workoutId, setIds[0], aSet(blockId, { reps: 1 })))).toEqual(NOT_FOUND);
      expect(answer(await put(bob, workoutId, randomUUID(), aSet(blockId)))).toEqual(NOT_FOUND);
    }
    expect(answer(await put(bob, own.id, setIds[0], aSet(blocks[0].id, { reps: 1 })))).toEqual(NOT_FOUND);
    expect(answer(await remove(bob, id, setIds[0]))).toEqual(NOT_FOUND);
    expect(ok(await remove(bob, own.id, setIds[0]))).toEqual(his);
    expect(await everything(db)).toEqual(before);
    expect(await current(ana)).toBeNull();
  });
});
