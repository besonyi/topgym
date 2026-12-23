import type { FinishSummary, PlannedBlockInput, ProgramView, SetInput, TargetValues, WorkoutView } from '@topgym/shared';
import { eq } from 'drizzle-orm';
import { programs, targetChanges, targets } from '../src/db/schema';
import { answer, bench, block, hold, program, reps, squat } from './builders';
import type { Caller } from './helpers';
import {
  activate,
  add,
  aSet,
  current,
  everything,
  finish,
  log,
  logAll,
  ok,
  programRows,
  readProgram,
  setUp,
  start,
  startWith,
  swap,
  targetsOf,
  times,
} from './training';

/** Five good sets of squats raise 60 kg to 62.5 kg. */
const FIVE = times(5);
const squatAt = (weightG: number | null) => reps(5, 5, 5, weightG);
const squatHit = {
  exerciseId: 'barbell-squat',
  outcome: 'hit',
  dropped: false,
  before: squatAt(60_000),
  after: squatAt(62_500),
  misses: 0,
  rule: 'weight_every_time',
};
const unchanged = (exerciseId: string, values: TargetValues) => ({
  exerciseId,
  outcome: 'none',
  dropped: false,
  before: values,
  after: values,
  misses: 0,
  rule: exerciseId === 'barbell-squat' ? 'weight_every_time' : 'reps_then_weight',
});

const standing = ({ status, week, nextPlannedWorkoutId, plannedWorkouts: days }: ProgramView) => [
  status,
  week,
  days.find(({ id }) => id === nextPlannedWorkoutId)?.name ?? null,
];

/** Changes the first target of a program by hand. */
async function editFirst(call: Caller, programId: string, change: (block: PlannedBlockInput) => void) {
  const view = await readProgram(call, programId);
  change(view.plannedWorkouts[0].blocks[0]);
  return ok<ProgramView>(await call('PUT', `/api/programs/${programId}`, view));
}

describe('finishing a workout', () => {
  it('raises a target after a hit and says so', async () => {
    const { clock, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    await logAll(ana, workout, 0, FIVE);
    await logAll(ana, workout, 1, [{ reps: 12, weightG: 40_000 }, { reps: 9, weightG: 40_000 }, { reps: 8, weightG: 40_000 }]);
    const logged = (await current(ana))!;
    clock.advance(3600);

    const summary = await finish(ana, workout.id);

    expect(summary).toEqual({
      workout: { ...logged, finishedAt: '2026-12-23T11:00:00.000Z' },
      changes: [
        squatHit,
        {
          exerciseId: 'barbell-bench-press',
          outcome: 'hold',
          dropped: false,
          before: reps(3, 8, 12, 40_000),
          after: reps(3, 8, 12, 40_000),
          misses: 0,
          rule: 'reps_then_weight',
        },
      ],
    });
    expect(await current(ana)).toBeNull();
    expect(targetsOf(await readProgram(ana, view.id))).toEqual([
      [
        { values: squatAt(62_500), missCount: 0 },
        { values: reps(3, 8, 12, 40_000), missCount: 0 },
      ],
    ]);
  });

  it.each<[string, PlannedBlockInput, Array<Partial<SetInput>>, string, TargetValues]>([
    [
      'less assistance',
      block('machine-assisted-pull-up', reps(3, 5, 8, 30_000)),
      times(3, { reps: 8, weightG: 30_000 }),
      'hit',
      reps(3, 5, 8, 27_500),
    ],
    [
      'a longer hold',
      block('front-plank', hold(2, 60)),
      times(2, { reps: null, seconds: 60, weightG: null }),
      'hit',
      hold(2, 65),
    ],
    [
      'one more rep without added weight',
      block('archer-push-up', reps(2, 8, 10)),
      times(2, { reps: 10, weightG: null }),
      'hit',
      reps(2, 9, 11),
    ],
    ['the first weight', squat(null), times(5, { weightG: 50_000 }), 'hit', squatAt(52_500)],
    ['the lowest weight used', squat(), [...times(4, { weightG: 70_000 }), { weightG: 65_000 }], 'hit', squatAt(67_500)],
    ['a miss after too few sets', squat(), times(4), 'miss', squatAt(60_000)],
  ])('gives %s', async (_name, planned, sets, outcome, after) => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, planned);
    await logAll(ana, workout, 0, sets);
    const { changes } = await finish(ana, workout.id);
    const missCount = outcome === 'miss' ? 1 : 0;
    expect(changes).toEqual([
      {
        exerciseId: planned.exerciseId,
        outcome,
        dropped: false,
        before: planned.values,
        after,
        misses: missCount,
        rule: planned.rule,
      },
    ]);
    expect(targetsOf(await readProgram(ana, view.id))).toEqual([[{ values: after, missCount }]]);
  });

  it('drops a target after three misses in a row', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat(100_000)]], { weeks: 4 }));
    const seen = [];
    for (let week = 1; week <= 3; week++) {
      const workout = await start(ana, view.id);
      await logAll(ana, workout, 0, times(5, { reps: 4, weightG: 100_000 }));
      const [{ outcome, dropped, after, misses }] = (await finish(ana, workout.id)).changes;
      const [[{ missCount }]] = targetsOf(await readProgram(ana, view.id));
      seen.push([outcome, dropped, after, misses, missCount]);
    }
    expect(seen).toEqual([
      ['miss', false, squatAt(100_000), 1, 1],
      ['miss', false, squatAt(100_000), 2, 2],
      // The target starts again from none.
      ['miss', true, squatAt(90_000), 3, 0],
    ]);
  });

  it('says after how many misses a target dropped that could not get easier before', async () => {
    const { db, ana } = await setUp();
    const view = await activate(ana, program([[block('archer-push-up', reps(1, 1, 1))]], { weeks: 9 }));
    const miss = async () => {
      const workout = await start(ana, view.id);
      await logAll(ana, workout, 0, [{ reps: 0, weightG: null }]);
      return (await finish(ana, workout.id)).changes[0];
    };
    for (let misses = 1; misses <= 4; misses++) expect(await miss()).toMatchObject({ dropped: false, misses });
    await db.update(targets).set({ values: reps(1, 8, 10) });
    expect(await miss()).toMatchObject({ dropped: true, after: reps(1, 7, 9), misses: 5 });
  });

  it('counts the planned sets in order of position, and no others', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    // Logged first, but done sixth.
    await log(ana, workout.id, aSet(workout.blocks[0].id, { position: 9, reps: 1, weightG: 20_000 }));
    await logAll(ana, workout, 0, FIVE);
    expect((await finish(ana, workout.id)).changes).toEqual([squatHit]);
  });

  it('ignores warm-up sets', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, [{ warmUp: true, reps: 3, weightG: 20_000 }, ...FIVE]);
    expect((await finish(ana, workout.id)).changes).toEqual([squatHit]);
  });

  it('keeps the targets of two active programs apart', async () => {
    const { ana } = await setUp();
    const first = await activate(ana, program([[squat()]]));
    const second = await activate(ana, program([[squat()]]));
    const workout = await start(ana, first.id);
    await logAll(ana, workout, 0, FIVE);
    await finish(ana, workout.id);
    expect(targetsOf(await readProgram(ana, first.id))).toEqual([[{ values: squatAt(62_500), missCount: 0 }]]);
    expect(await readProgram(ana, second.id)).toEqual(second);
  });

  it('raises a target for every day that shares it', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat()], [bench()], [squat()]]));
    const a = await start(ana, view.id);
    await logAll(ana, a, 0, FIVE);
    await finish(ana, a.id);
    const b = await start(ana, view.id);
    await logAll(ana, b, 0, times(1, { reps: 8, weightG: 40_000 }));
    await finish(ana, b.id);
    const c = await start(ana, view.id);
    expect(c).toMatchObject({ name: 'C', blocks: [{ target: squatAt(62_500) }] });
  });

  it('changes nothing for swapped and added blocks', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    ok(await swap(ana, workout, 0, 'barbell-bench-press'));
    const changed = ok<WorkoutView>(await add(ana, workout.id, 'barbell-squat', 2));
    await logAll(ana, changed, 0, times(5, { weightG: 100_000 }));
    await logAll(ana, changed, 2, times(5, { weightG: 100_000 }));
    const before = await db.select().from(targets).orderBy(targets.id);

    expect((await finish(ana, workout.id)).changes).toEqual([
      unchanged('barbell-bench-press', reps(3, 8, 12, 40_000)),
    ]);
    expect(await db.select().from(targets).orderBy(targets.id)).toEqual(before);
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 2, 'A']);
  });

  it('counts a block that was swapped back or swapped permanently', async () => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    ok(await swap(ana, workout, 0, 'push-up'));
    ok(await swap(ana, workout, 0, 'barbell-squat'));
    const swapped = ok<WorkoutView>(await swap(ana, workout, 1, 'dumbbell-bench-press', true));
    await logAll(ana, swapped, 0, FIVE);
    await logAll(ana, swapped, 1, times(3, { reps: 12, weightG: 20_000 }));
    expect((await finish(ana, workout.id)).changes).toEqual([
      squatHit,
      {
        exerciseId: 'dumbbell-bench-press',
        outcome: 'hit',
        dropped: false,
        before: reps(3, 8, 12, null),
        after: reps(3, 8, 12, 21_000),
        misses: 0,
        rule: 'reps_then_weight',
      },
    ]);
    expect(targetsOf(await readProgram(ana, view.id))[0][1].values).toEqual(reps(3, 8, 12, 21_000));
  });

  it('changes no program after a one-off workout', async () => {
    const { db, ana } = await setUp();
    await activate(ana, program([[squat()]]));
    const { id } = await start(ana);
    const workout = ok<WorkoutView>(await add(ana, id, 'barbell-squat'));
    await logAll(ana, workout, 0, times(5, { weightG: 100_000 }));
    const before = await programRows(db);
    expect((await finish(ana, id)).changes).toEqual([]);
    expect(await programRows(db)).toEqual(before);
  });

  it('gives a block without sets no result, and the planned workout still counts as done', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat(), bench()], [squat()]]));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    expect((await finish(ana, workout.id)).changes).toEqual([
      squatHit,
      unchanged('barbell-bench-press', reps(3, 8, 12, 40_000)),
    ]);
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 1, 'B']);
  });

  it('is possible with only warm-up sets', async () => {
    const { db, ana } = await setUp();
    const view = await activate(ana, program([[squat()], [bench()]]));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, times(5, { warmUp: true }));
    const before = await db.select().from(targets).orderBy(targets.id);
    expect((await finish(ana, workout.id)).changes).toEqual([unchanged('barbell-squat', squatAt(60_000))]);
    expect(await db.select().from(targets).orderBy(targets.id)).toEqual(before);
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 1, 'B']);
  });

  it('is refused without any set', async () => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const before = await everything(db);
    const empty = [409, { error: 'empty_workout' }];
    expect(answer(await ana('POST', `/api/workouts/${workout.id}/finish`))).toEqual(empty);
    expect(await everything(db)).toEqual(before);
    expect((await ana('DELETE', `/api/workouts/${workout.id}`)).statusCode).toBe(204);
    const oneOff = await start(ana);
    expect(answer(await ana('POST', `/api/workouts/${oneOff.id}/finish`))).toEqual(empty);
  });

  it('ends the program after its last planned workout', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat()]], { weeks: 1 }));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    await finish(ana, workout.id);
    const done = await readProgram(ana, view.id);
    expect(standing(done)).toEqual(['finished', 1, null]);
    expect(targetsOf(done)).toEqual([[{ values: squatAt(62_500), missCount: 0 }]]);
  });

  it('raises the version of the program, so that an editor opened before cannot undo it', async () => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, FIVE);
    await finish(ana, workout.id);
    expect(answer(await ana('PUT', `/api/programs/${view.id}`, view))).toEqual([409, { error: 'program_changed' }]);
  });
});

describe('finishing a workout again', () => {
  it('gives the same summary and changes nothing', async () => {
    const { db, clock, ana } = await setUp();
    const view = await activate(ana, program([[squat(), bench()], [bench()], [squat()]]));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    clock.advance(60);
    const summary = await finish(ana, workout.id);
    const before = await everything(db);
    clock.advance(60);
    expect(await finish(ana, workout.id)).toEqual(summary);
    expect(await everything(db)).toEqual(before);
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 1, 'B']);
  });

  it('at the same moment does so once', async () => {
    const { db, ana } = await setUp();
    const view = await activate(ana, program([[squat()], [bench()], [squat()]]));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    const responses = await Promise.all(times(4).map(() => ana('POST', `/api/workouts/${workout.id}/finish`)));
    const [first, ...others] = responses.map((response) => ok<FinishSummary>(response));
    expect(first.changes).toEqual([squatHit]);
    for (const other of others) expect(other).toEqual(first);
    const after = await readProgram(ana, view.id);
    expect(standing(after)).toEqual(['active', 1, 'B']);
    expect(targetsOf(after)[0]).toEqual([{ values: squatAt(62_500), missCount: 0 }]);
    expect(await db.$count(targetChanges)).toBe(1);
  });
});

describe('finishing when the program changed during the workout', () => {
  it('does not move a program whose next planned workout is another one', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat()], [bench()], [squat()]]));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    const skipped = { plannedWorkoutId: view.nextPlannedWorkoutId, week: 1 };
    ok(await ana('POST', `/api/programs/${view.id}/skip`, skipped));
    expect((await finish(ana, workout.id)).changes).toEqual([squatHit]);
    const after = await readProgram(ana, view.id);
    expect(standing(after)).toEqual(['active', 1, 'B']);
    expect(targetsOf(after)[0]).toEqual([{ values: squatAt(62_500), missCount: 0 }]);
  });

  it('does not move a program that has the same planned workout next, but in another week', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat()]], { weeks: 4 }));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    const skipped = { plannedWorkoutId: view.nextPlannedWorkoutId, week: 1 };
    ok(await ana('POST', `/api/programs/${view.id}/skip`, skipped));
    await finish(ana, workout.id);
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 2, 'A']);
  });

  it('does not move an inactive program, but still changes its targets', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat()], [bench()]]));
    const workout = await start(ana, view.id);
    await logAll(ana, workout, 0, FIVE);
    ok(await ana('POST', `/api/programs/${view.id}/deactivate`));
    expect((await finish(ana, workout.id)).changes).toEqual([squatHit]);
    const after = await readProgram(ana, view.id);
    expect(standing(after)).toEqual(['inactive', 1, 'A']);
    expect(targetsOf(after)[0]).toEqual([{ values: squatAt(62_500), missCount: 0 }]);
  });

  it.each<[string, (block: PlannedBlockInput) => void, TargetValues]>([
    ['weight', (one) => (one.values.weightG = 70_000), squatAt(70_000)],
    ['step', (one) => (one.stepG = 5000), squatAt(60_000)],
  ])('leaves a target alone whose %s was changed by hand', async (_name, change, values) => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, FIVE);
    await editFirst(ana, view.id, change);
    const before = await db.select().from(targets);
    expect((await finish(ana, workout.id)).changes).toEqual([unchanged('barbell-squat', values)]);
    expect(await db.select().from(targets)).toEqual(before);
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 2, 'A']);
  });

  it('works without the target, the planned workout or the program', async () => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, FIVE);
    const edited = { ...view, plannedWorkouts: [{ name: 'New', blocks: [bench()] }] };
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    expect(await finish(ana, workout.id)).toMatchObject({ workout: { programId: view.id }, changes: [] });
    expect(standing(await readProgram(ana, view.id))).toEqual(['active', 1, 'New']);

    const next = await start(ana, view.id);
    await logAll(ana, next, 0, times(3, { reps: 12, weightG: 40_000 }));
    expect((await ana('DELETE', `/api/programs/${view.id}`)).statusCode).toBe(204);
    expect(await finish(ana, next.id)).toMatchObject({ workout: { programId: null }, changes: [] });
  });

  it('keeps the summary when the program is deleted afterwards', async () => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, FIVE);
    const summary = await finish(ana, workout.id);
    expect((await ana('DELETE', `/api/programs/${view.id}`)).statusCode).toBe(204);
    expect(await finish(ana, workout.id)).toEqual({ ...summary, workout: { ...summary.workout, programId: null } });
  });
});

describe('two blocks of a workout with the same target', () => {
  /** Days A (squat, bench) and B (squat); the squat of A moves away, and bench then becomes a squat on that target. */
  async function sharedTarget() {
    const all = await setUp();
    const { ana } = all;
    const like = (exerciseId: string) => ({ ...squat(), exerciseId });
    const view = await activate(ana, program([[squat(), like('barbell-bench-press')], [bench()]]));
    const workout = await start(ana, view.id);
    const edited = structuredClone(view);
    edited.plannedWorkouts[1].blocks.push(edited.plannedWorkouts[0].blocks.shift()!);
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    const shared = ok<WorkoutView>(await swap(ana, workout, 1, 'barbell-squat', true));
    const target = async () => targetsOf(await readProgram(ana, view.id))[0];
    return { ...all, workout: shared, target };
  }

  it('counts the first one', async () => {
    const { db, ana, workout, target } = await sharedTarget();
    await logAll(ana, workout, 0, FIVE);
    await logAll(ana, workout, 1, times(5, { weightG: 100_000 }));
    expect((await finish(ana, workout.id)).changes).toEqual([squatHit]);
    expect(await target()).toEqual([{ values: squatAt(62_500), missCount: 0 }]);
    expect(await db.select().from(targetChanges)).toMatchObject([{ workoutBlockId: workout.blocks[0].id }]);
  });

  it('counts the second one if the first has no working sets', async () => {
    const { db, ana, workout, target } = await sharedTarget();
    await logAll(ana, workout, 0, [{ warmUp: true }]);
    await logAll(ana, workout, 1, times(5, { weightG: 100_000 }));
    expect((await finish(ana, workout.id)).changes).toEqual([{ ...squatHit, after: squatAt(102_500) }]);
    expect(await target()).toEqual([{ values: squatAt(102_500), missCount: 0 }]);
    expect(await db.select().from(targetChanges)).toMatchObject([{ workoutBlockId: workout.blocks[1].id }]);
  });

  it('gives one line when neither has working sets', async () => {
    const { ana, workout } = await sharedTarget();
    await logAll(ana, workout, 1, [{ warmUp: true }]);
    expect((await finish(ana, workout.id)).changes).toEqual([unchanged('barbell-squat', squatAt(60_000))]);
  });
});

it('finishing succeeds while its program is deleted', async () => {
  const { db, ana } = await setUp();
  for (let round = 0; round < 5; round++) {
    const { program: view, workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, FIVE);
    const [finished, deleted] = await Promise.all([
      ana('POST', `/api/workouts/${workout.id}/finish`),
      ana('DELETE', `/api/programs/${view.id}`),
    ]);
    expect([finished.statusCode, deleted.statusCode]).toEqual([200, 204]);
    expect(await db.select().from(programs).where(eq(programs.id, view.id))).toEqual([]);
  }
});
