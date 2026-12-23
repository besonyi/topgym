import { randomUUID } from 'node:crypto';
import type { PlannedBlockInput, ProgramInput, ProgramView, SetInput, WorkoutView } from '@topgym/shared';
import { eq, sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import type { Db } from '../src/db/client';
import {
  plannedBlocks,
  plannedWorkouts,
  programs,
  targets,
  workoutBlocks,
  workouts,
  workoutSets,
} from '../src/db/schema';
import { seedExercises } from '../src/exercises/seed';
import { lockProgram, writeTargetState } from '../src/programs/service';
import { answer, bench, block, hold, program, reps, squat, VALIDATION } from './builders';
import { createTestApp, signIn, type Caller } from './helpers';

const NOT_FOUND = [404, { error: 'not_found' }];
const FINISHED = [409, { error: 'workout_finished' }];
const CHANGED = [409, { error: 'program_changed' }];
const EXERCISE_CHANGED = [409, { error: 'exercise_changed' }];

const pushUp = () => block('push-up', reps(3, 10, 10));

async function setUp() {
  const { app, db, clock } = await createTestApp();
  await seedExercises(db);
  return { app, db, clock, ana: await signIn(app, 'ana') };
}

function ok<T>(response: LightMyRequestResponse): T {
  expect(response.statusCode, response.body).toBe(200);
  return response.json();
}

const readProgram = async (call: Caller, id: string) => ok<ProgramView>(await call('GET', `/api/programs/${id}`));
async function activate(call: Caller, input: ProgramInput): Promise<ProgramView> {
  const { id } = ok<ProgramView>(await call('POST', '/api/programs', input));
  return ok(await call('POST', `/api/programs/${id}/activate`));
}

const start = async (call: Caller, programId?: string) =>
  ok<WorkoutView>(await call('POST', '/api/workouts', { programId }));
const current = async (call: Caller) => ok<WorkoutView | null>(await call('GET', '/api/workouts/current'));
/** Starts a workout of a new program with these blocks. */
async function startWith(call: Caller, ...blocks: PlannedBlockInput[]) {
  const view = await activate(call, program([blocks]));
  return { program: view, workout: await start(call, view.id) };
}

/** A set of squats, unless changed. */
const aSet = (blockId: string, more: Partial<SetInput> = {}): SetInput => ({
  blockId,
  exerciseId: 'barbell-squat',
  position: 0,
  reps: 5,
  seconds: null,
  weightG: 60_000,
  warmUp: false,
  ...more,
});
const put = (call: Caller, workoutId: string, setId: string, body: object) =>
  call('PUT', `/api/workouts/${workoutId}/sets/${setId}`, body);
const log = async (call: Caller, workoutId: string, body: SetInput) =>
  ok<WorkoutView>(await put(call, workoutId, randomUUID(), body));

const add = (call: Caller, workoutId: string, exerciseId: string, position = 0, id: string = randomUUID()) =>
  call('POST', `/api/workouts/${workoutId}/blocks`, { id, exerciseId, position });
const swap = (call: Caller, workout: WorkoutView, index: number, exerciseId: string, permanent = false) =>
  call('POST', `/api/workouts/${workout.id}/blocks/${workout.blocks[index].id}/swap`, { exerciseId, permanent });

/** Finishes a workout without any of what finishing it does to a program. */
const finish = (db: Db, id: string, at: Date) =>
  db.update(workouts).set({ finishedAt: at }).where(eq(workouts.id, id));

const programRows = async (db: Db) => [
  await db.select().from(programs).orderBy(programs.id),
  await db.select().from(plannedWorkouts).orderBy(plannedWorkouts.id),
  await db.select().from(plannedBlocks).orderBy(plannedBlocks.id),
  await db.select().from(targets).orderBy(targets.id),
];
const everything = async (db: Db) => [
  ...(await programRows(db)),
  await db.select().from(workouts).orderBy(workouts.id),
  await db.select().from(workoutBlocks).orderBy(workoutBlocks.id),
  await db.select().from(workoutSets).orderBy(workoutSets.id),
];

const exerciseIds = (workout: WorkoutView) => workout.blocks.map((one) => one.exerciseId);

describe('starting a workout', () => {
  it("copies the program's next planned workout", async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat(), { ...bench(), restSeconds: 120 }], [pushUp()]]));

    const workout = await start(ana, view.id);

    const common = { id: expect.any(String), swapped: false, lastSets: [], sets: [] };
    expect(workout).toEqual({
      id: expect.any(String),
      name: 'A',
      programId: view.id,
      startedAt: '2026-12-23T10:00:00.000Z',
      finishedAt: null,
      blocks: [
        { ...common, exerciseId: 'barbell-squat', restSeconds: 90, target: reps(5, 5, 5, 60_000) },
        { ...common, exerciseId: 'barbell-bench-press', restSeconds: 120, target: reps(3, 8, 12, 40_000) },
      ],
    });
    expect(await current(ana)).toEqual(workout);
    expect(await readProgram(ana, view.id)).toEqual(view);
  });

  it('takes the planned workout that is next', async () => {
    const { ana } = await setUp();
    const { id, nextPlannedWorkoutId } = await activate(ana, program([[squat()], [bench()]]));
    ok(await ana('POST', `/api/programs/${id}/skip`, { plannedWorkoutId: nextPlannedWorkoutId }));
    expect(await start(ana, id)).toMatchObject({ name: 'B', blocks: [{ exerciseId: 'barbell-bench-press' }] });
  });

  it('keeps where it came from and the whole target', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    const [planned] = view.plannedWorkouts;
    expect(await db.select().from(workouts)).toMatchObject([{ programId: view.id, plannedWorkoutId: planned.id }]);
    expect(await db.select().from(workoutBlocks)).toMatchObject([
      {
        id: workout.blocks[0].id,
        plannedBlockId: planned.blocks[0].id,
        targetId: planned.blocks[0].targetId,
        targetSnapshot: { rule: 'weight_every_time', stepG: 2500, values: reps(5, 5, 5, 60_000), missCount: 0 },
      },
    ]);
  });

  it('is not changed by editing or deleting the program afterwards', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());

    const edited = structuredClone(view);
    Object.assign(edited, { name: 'Other', plannedWorkouts: [{ name: 'New', blocks: [bench(80_000)] }] });
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    expect(await current(ana)).toEqual(workout);
    expect(await db.select().from(workouts)).toMatchObject([{ programId: view.id, plannedWorkoutId: null }]);

    expect((await ana('DELETE', `/api/programs/${view.id}`)).statusCode).toBe(204);
    expect(await current(ana)).toEqual({ ...workout, programId: null });
    for (const row of await db.select().from(workoutBlocks)) {
      expect(row).toMatchObject({ plannedBlockId: null, targetId: null, targetSnapshot: { stepG: 2500 } });
    }
  });

  it('without a program gives an empty one-off workout', async () => {
    const { ana } = await setUp();
    const workout = await start(ana);
    expect(workout).toMatchObject({ name: '', programId: null, blocks: [] });
    expect(await current(ana)).toEqual(workout);
  });

  it('needs an active program', async () => {
    const { ana } = await setUp();
    const inactive = ok<ProgramView>(await ana('POST', '/api/programs', program([[squat()]])));
    const done = await activate(ana, program([[squat()]], { weeks: 1 }));
    ok(await ana('POST', `/api/programs/${done.id}/skip`, { plannedWorkoutId: done.nextPlannedWorkoutId }));
    for (const { id } of [inactive, done]) {
      const response = await ana('POST', '/api/workouts', { programId: id });
      expect(answer(response)).toEqual([409, { error: 'program_not_active' }]);
    }
    expect(await current(ana)).toBeNull();
  });

  it('answers with the workout in progress if there is one', async () => {
    const { db, clock, ana } = await setUp();
    const view = await activate(ana, program([[squat()]]));
    const { id } = await start(ana, view.id);
    const inProgress = [409, { error: 'workout_in_progress', workoutId: id }];
    expect(answer(await ana('POST', '/api/workouts', { programId: view.id }))).toEqual(inProgress);
    expect(answer(await ana('POST', '/api/workouts', {}))).toEqual(inProgress);
    ok(await ana('POST', `/api/programs/${view.id}/deactivate`));
    expect(answer(await ana('POST', '/api/workouts', { programId: view.id }))).toEqual(inProgress);
    expect(await db.$count(workouts)).toBe(1);

    await finish(db, id, clock.now());
    expect((await start(ana)).id).not.toBe(id);
  });

  it('happens once when it is asked for several times at the same moment', async () => {
    const { ana } = await setUp();
    const first = await activate(ana, program([[squat()]]));
    const second = await activate(ana, program([[bench()]]));
    const bodies = [{ programId: first.id }, { programId: second.id }, {}, {}, { programId: first.id }];
    const responses = await Promise.all(bodies.map((body) => ana('POST', '/api/workouts', body)));

    const workoutId = (await current(ana))!.id;
    const [started, ...refused] = responses.sort((a, b) => a.statusCode - b.statusCode);
    expect(ok<WorkoutView>(started).id).toBe(workoutId);
    for (const response of refused) {
      expect(answer(response)).toEqual([409, { error: 'workout_in_progress', workoutId }]);
    }
  });

  it('is separate for each person', async () => {
    const { app, ana } = await setUp();
    const bob = await signIn(app, 'bob');
    const hers = await start(ana);
    expect(await current(bob)).toBeNull();
    const his = await start(bob);
    expect((await current(ana))!.id).toBe(hers.id);
    expect((await current(bob))!.id).toBe(his.id);
  });

  it('refuses a program id that could not be one', async () => {
    const { ana } = await setUp();
    expect(answer(await ana('POST', '/api/workouts', { programId: '1' }))).toEqual(VALIDATION);
  });
});

describe("another person's workout", () => {
  it('answers 404 on every route and stays as it was', async () => {
    const { app, db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    const blockId = workout.blocks[0].id;
    const setId = randomUUID();
    ok(await put(ana, workout.id, setId, aSet(blockId)));
    const bob = await signIn(app, 'bob');
    const before = await everything(db);

    const url = `/api/workouts/${workout.id}`;
    const calls = [
      ['POST', '/api/workouts', { programId: view.id }],
      ['PUT', `${url}/sets/${setId}`, aSet(blockId, { reps: 1 })],
      ['PUT', `${url}/sets/${randomUUID()}`, aSet(blockId)],
      ['DELETE', `${url}/sets/${setId}`],
      ['POST', `${url}/blocks`, { id: randomUUID(), exerciseId: 'push-up', position: 0 }],
      ['PATCH', `${url}/blocks/${blockId}`, { position: 1 }],
      ['DELETE', `${url}/blocks/${blockId}`],
      ['POST', `${url}/blocks/${blockId}/swap`, { exerciseId: 'push-up', permanent: false }],
      ['POST', `${url}/blocks/${blockId}/swap`, { exerciseId: 'barbell-bench-press', permanent: true }],
      ['DELETE', url],
    ] as const;
    for (const [method, path, payload] of calls) {
      expect(answer(await bob(method, path, payload)), `${method} ${path}`).toEqual(NOT_FOUND);
    }
    expect(await everything(db)).toEqual(before);
  });

  it('cannot be reached through one of your own', async () => {
    const { app, db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const hers = workout.blocks[0].id;
    const setId = randomUUID();
    ok(await put(ana, workout.id, setId, aSet(hers)));
    const bob = await signIn(app, 'bob');
    const { workout: own } = await startWith(bob, squat());
    const before = await everything(db);

    const url = `/api/workouts/${own.id}`;
    const calls = [
      ['PUT', `${url}/sets/${randomUUID()}`, aSet(hers)],
      ['PUT', `${url}/sets/${setId}`, aSet(hers, { reps: 1 })],
      ['PUT', `${url}/sets/${setId}`, aSet(own.blocks[0].id, { reps: 1 })],
      ['POST', `${url}/blocks`, { id: hers, exerciseId: 'push-up', position: 0 }],
      ['PATCH', `${url}/blocks/${hers}`, { position: 0 }],
      ['POST', `${url}/blocks/${hers}/swap`, { exerciseId: 'push-up', permanent: false }],
      ['POST', `${url}/blocks/${hers}/swap`, { exerciseId: 'barbell-bench-press', permanent: true }],
    ] as const;
    for (const [method, path, payload] of calls) {
      expect(answer(await bob(method, path, payload)), `${method} ${path}`).toEqual(NOT_FOUND);
    }
    // Deleting answers as if it were done, and does nothing.
    expect(ok(await bob('DELETE', `${url}/sets/${setId}`))).toEqual(own);
    expect(ok(await bob('DELETE', `${url}/blocks/${hers}`))).toEqual(own);
    expect(await everything(db)).toEqual(before);
  });

  it('answers 404 for ids that could not be one, and 401 without a sign-in', async () => {
    const { app, ana } = await setUp();
    const { id } = await start(ana);
    expect(answer(await ana('DELETE', '/api/workouts/1'))).toEqual(NOT_FOUND);
    expect(answer(await ana('DELETE', `/api/workouts/${id}/sets/1`))).toEqual(NOT_FOUND);
    expect(answer(await ana('DELETE', `/api/workouts/${id}/blocks/1`))).toEqual(NOT_FOUND);
    expect((await app.inject({ url: '/api/workouts/current' })).statusCode).toBe(401);
  });
});

describe('logging sets', () => {
  it('stores a set once, however often it is sent', async () => {
    const { db, clock, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const setId = randomUUID();
    const body = aSet(workout.blocks[0].id);

    const logged = ok<WorkoutView>(await put(ana, workout.id, setId, body));
    const { blockId: _blockId, exerciseId: _exerciseId, ...values } = body;
    expect(logged.blocks[0].sets).toEqual([{ id: setId, ...values, loggedAt: '2026-12-23T10:00:00.000Z' }]);

    clock.advance(60);
    expect(ok(await put(ana, workout.id, setId, body))).toEqual(logged);
    expect(ok(await put(ana, workout.id, setId.toUpperCase(), body))).toEqual(logged);
    expect(await current(ana)).toEqual(logged);
    expect(await db.$count(workoutSets)).toBe(1);
  });

  it('stores a set once when it is sent twice at the same moment', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const setId = randomUUID();
    const send = () => put(ana, workout.id, setId, aSet(workout.blocks[0].id));
    for (const response of await Promise.all([send(), send(), send()])) {
      expect(ok<WorkoutView>(response).blocks[0].sets).toHaveLength(1);
    }
  });

  it('changes a set in place', async () => {
    const { clock, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const blockId = workout.blocks[0].id;
    const setId = randomUUID();
    ok(await put(ana, workout.id, setId, aSet(blockId)));
    clock.advance(60);
    await log(ana, workout.id, aSet(blockId, { reps: 4 }));

    const changed = ok<WorkoutView>(
      await put(ana, workout.id, setId, aSet(blockId, { reps: 3, weightG: 50_000, warmUp: true })),
    );

    expect(changed.blocks[0].sets).toMatchObject([
      { id: setId, reps: 3, weightG: 50_000, warmUp: true, loggedAt: '2026-12-23T10:00:00.000Z' },
      { reps: 4, loggedAt: '2026-12-23T10:01:00.000Z' },
    ]);
  });

  it('orders sets by position, then by when they were logged', async () => {
    const { clock, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const blockId = workout.blocks[0].id;
    // The first set could not be saved until the others were.
    for (const [position, reps] of [[1, 2], [2, 3], [0, 1], [2, 4]]) {
      await log(ana, workout.id, aSet(blockId, { position, reps }));
      clock.advance(1);
    }
    const { sets } = (await current(ana))!.blocks[0];
    expect(sets.map((set) => [set.position, set.reps])).toEqual([[0, 1], [1, 2], [2, 3], [2, 4]]);

    const moved = ok<WorkoutView>(await put(ana, workout.id, sets[0].id, aSet(blockId, { position: 999, reps: 1 })));
    expect(moved.blocks[0].sets.map((set) => set.reps)).toEqual([2, 3, 4, 1]);
  });

  it.each([
    ['for today', false],
    ['permanently', true],
  ])('refuses a set of the exercise that was swapped %s', async (_name, permanent) => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const blockId = workout.blocks[0].id;
    ok(await swap(ana, workout, 0, 'barbell-bench-press', permanent));
    const before = await everything(db);
    expect(answer(await put(ana, workout.id, randomUUID(), aSet(blockId)))).toEqual(EXERCISE_CHANGED);
    // Also when its numbers would not fit the new exercise.
    ok(await swap(ana, workout, 0, 'front-plank'));
    expect(answer(await put(ana, workout.id, randomUUID(), aSet(blockId)))).toEqual(EXERCISE_CHANGED);
    ok(await swap(ana, workout, 0, 'barbell-bench-press'));
    expect(await everything(db)).toEqual(before);

    await log(ana, workout.id, aSet(blockId, { exerciseId: 'barbell-bench-press' }));
  });

  it('refuses a change to a set that names another exercise', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const setId = randomUUID();
    const logged = ok(await put(ana, workout.id, setId, aSet(workout.blocks[0].id)));
    const stale = aSet(workout.blocks[0].id, { exerciseId: 'barbell-bench-press', reps: 1 });
    expect(answer(await put(ana, workout.id, setId, stale))).toEqual(EXERCISE_CHANGED);
    expect(await current(ana)).toEqual(logged);
  });

  it('orders sets logged at the same moment by id', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const ids = Array.from({ length: 5 }, () => randomUUID());
    for (const id of ids) ok(await put(ana, workout.id, id, aSet(workout.blocks[0].id)));
    expect((await current(ana))!.blocks[0].sets.map((set) => set.id)).toEqual(ids.sort());
  });

  it('does not move a set to another block', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat(), bench());
    const setId = randomUUID();
    const logged = ok(await put(ana, workout.id, setId, aSet(workout.blocks[0].id)));
    const other = aSet(workout.blocks[1].id, { exerciseId: 'barbell-bench-press' });
    expect(answer(await put(ana, workout.id, setId, other))).toEqual(VALIDATION);
    expect(await current(ana)).toEqual(logged);
  });

  it('refuses the id of a set in an older workout of your own', async () => {
    const { db, clock, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    const setId = randomUUID();
    ok(await put(ana, workout.id, setId, aSet(workout.blocks[0].id)));
    await finish(db, workout.id, clock.now());
    const next = await start(ana, view.id);
    const before = await everything(db);
    expect(answer(await put(ana, next.id, setId, aSet(next.blocks[0].id, { reps: 1 })))).toEqual(NOT_FOUND);
    expect(await everything(db)).toEqual(before);
  });

  it('lets one of two workouts have an id that both send at the same moment', async () => {
    const { app, db, ana } = await setUp();
    const bob = await signIn(app, 'bob');
    const { workout: hers } = await startWith(ana, squat());
    const { workout: his } = await startWith(bob, squat());
    const setId = randomUUID();
    const responses = await Promise.all([
      put(ana, hers.id, setId, aSet(hers.blocks[0].id)),
      put(bob, his.id, setId, aSet(his.blocks[0].id)),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 404]);
    expect(await db.$count(workoutSets)).toBe(1);
  });

  const none = { reps: null, seconds: null, weightG: null };
  it.each<[string, string, Partial<SetInput>, Partial<SetInput>]>([
    ['weight and reps', 'barbell-squat', { reps: 5, weightG: 60_000 }, {}],
    ['no weight on the bar', 'barbell-squat', { reps: 0, weightG: 0 }, {}],
    ['the most reps and weight', 'barbell-squat', { reps: 1000, weightG: 1_000_000 }, {}],
    ['reps alone', 'push-up', { reps: 12 }, {}],
    ['reps with added weight', 'chin-ups', { reps: 8, weightG: 5000 }, {}],
    ['reps with an added weight of 0', 'chin-ups', { reps: 8, weightG: 0 }, { weightG: null }],
    ['seconds alone', 'front-plank', { seconds: 45 }, {}],
    ['the most seconds', 'front-plank', { seconds: 36_000 }, {}],
    ['seconds with an added weight of 0', 'front-plank', { seconds: 0, weightG: 0 }, { weightG: null }],
  ])('accepts %s', async (_name, exerciseId, given, stored) => {
    const { ana } = await setUp();
    const { id } = await start(ana);
    const { blocks } = ok<WorkoutView>(await add(ana, id, exerciseId));
    const logged = await log(ana, id, aSet(blocks[0].id, { exerciseId, ...none, ...given }));
    expect(logged.blocks[0].sets).toMatchObject([{ ...none, ...given, ...stored }]);
  });

  it.each<[string, string, object]>([
    ['weight and reps without a weight', 'barbell-squat', { reps: 5 }],
    ['weight and reps without reps', 'barbell-squat', { weightG: 60_000 }],
    ['seconds on weight and reps', 'barbell-squat', { reps: 5, weightG: 60_000, seconds: 30 }],
    ['bodyweight without reps', 'chin-ups', { weightG: 5000 }],
    ['seconds on bodyweight', 'push-up', { reps: 5, seconds: 30 }],
    ['added weight where none is taken', 'archer-push-up', { reps: 5, weightG: 5000 }],
    ['a hold without seconds', 'front-plank', {}],
    ['reps on a hold', 'front-plank', { seconds: 45, reps: 1 }],
    ['an added weight of 0 where none is taken', 'archer-push-up', { reps: 5, weightG: 0 }],
    ['added weight on a hold that takes none', 'hollow-body-hold', { seconds: 45, weightG: 5000 }],
    ['negative reps', 'push-up', { reps: -1 }],
    ['half a rep', 'push-up', { reps: 1.5 }],
    ['too many reps', 'push-up', { reps: 1001 }],
    ['too many seconds', 'front-plank', { seconds: 36_001 }],
    ['too much weight', 'barbell-squat', { reps: 5, weightG: 1_000_001 }],
    ['a negative weight', 'barbell-squat', { reps: 5, weightG: -1 }],
    ['no mark for a warm-up', 'push-up', { reps: 5, warmUp: undefined }],
    ['a negative position', 'push-up', { reps: 5, position: -1 }],
    ['a position past 999', 'push-up', { reps: 5, position: 1000 }],
    ['no position', 'push-up', { reps: 5, position: undefined }],
    ['no exercise', 'push-up', { reps: 5, exerciseId: undefined }],
    ['a block id that could not be one', 'push-up', { reps: 5, blockId: '1' }],
  ])('refuses %s', async (_name, exerciseId, given) => {
    const { db, ana } = await setUp();
    const { id } = await start(ana);
    const { blocks } = ok<WorkoutView>(await add(ana, id, exerciseId));
    const body = { ...aSet(blocks[0].id, { exerciseId, ...none }), ...given };
    expect(answer(await put(ana, id, randomUUID(), body))).toEqual(VALIDATION);
    expect(await db.$count(workoutSets)).toBe(0);
  });

  it('checks a changed set the same way', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const setId = randomUUID();
    const logged = ok(await put(ana, workout.id, setId, aSet(workout.blocks[0].id)));
    const body = aSet(workout.blocks[0].id, { weightG: null });
    expect(answer(await put(ana, workout.id, setId, body))).toEqual(VALIDATION);
    expect(await current(ana)).toEqual(logged);
  });

  it('stops at 50 sets a block, which can still be changed', async () => {
    const { db, clock, ana } = await setUp();
    const { workout } = await startWith(ana, squat(), bench());
    const [first, second] = workout.blocks;
    const { blockId: _blockId, exerciseId: _exerciseId, ...values } = aSet(first.id);
    const rows = Array.from({ length: 49 }, () => ({
      ...values,
      id: randomUUID(),
      workoutBlockId: first.id,
      loggedAt: clock.now(),
    }));
    await db.insert(workoutSets).values(rows);
    await log(ana, workout.id, aSet(first.id));

    expect(answer(await put(ana, workout.id, randomUUID(), aSet(first.id)))).toEqual(VALIDATION);
    ok(await put(ana, workout.id, rows[0].id, aSet(first.id, { reps: 1 })));
    await log(ana, workout.id, aSet(second.id, { exerciseId: 'barbell-bench-press' }));
    expect(await db.$count(workoutSets)).toBe(51);
  });
});

describe('deleting a set', () => {
  it('removes that set, and answers the same when it is gone', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const setId = randomUUID();
    const kept = await log(ana, workout.id, aSet(workout.blocks[0].id));
    ok(await put(ana, workout.id, setId, aSet(workout.blocks[0].id)));
    const url = `/api/workouts/${workout.id}/sets/${setId}`;
    expect(ok(await ana('DELETE', url))).toEqual(kept);
    expect(ok(await ana('DELETE', url))).toEqual(kept);
  });
});

describe('the blocks of a workout', () => {
  it('are added where asked, without a target', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat(), bench());
    const added = ok<WorkoutView>(await add(ana, workout.id, 'push-up', 1));
    expect(added.blocks).toEqual([
      workout.blocks[0],
      {
        id: expect.any(String),
        exerciseId: 'push-up',
        restSeconds: 90,
        swapped: false,
        target: null,
        lastSets: [],
        sets: [],
      },
      workout.blocks[1],
    ]);
    ok(await add(ana, workout.id, 'chin-ups', 0));
    const all = ok<WorkoutView>(await add(ana, workout.id, 'front-plank', 99));
    expect(exerciseIds(all)).toEqual([
      'chin-ups',
      'barbell-squat',
      'push-up',
      'barbell-bench-press',
      'front-plank',
    ]);
  });

  it('are added once, however often they are sent', async () => {
    const { db, clock, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    const id = randomUUID();
    const added = ok<WorkoutView>(await add(ana, workout.id, 'push-up', 0, id));
    expect(added.blocks[0].id).toBe(id);
    expect(ok(await add(ana, workout.id, 'push-up', 0, id))).toEqual(added);
    expect(ok(await add(ana, workout.id, 'push-up', 0, id.toUpperCase()))).toEqual(added);
    // The first answer was lost, and the block was changed since.
    const swapped = ok<WorkoutView>(await swap(ana, added, 0, 'chin-ups'));
    expect(ok(await add(ana, workout.id, 'push-up', 1, id))).toEqual(swapped);

    const second = randomUUID();
    const send = () => add(ana, workout.id, 'front-plank', 0, second);
    for (const response of await Promise.all([send(), send(), send()])) {
      expect(ok<WorkoutView>(response).blocks).toHaveLength(3);
    }

    await finish(db, workout.id, clock.now());
    const next = await start(ana, view.id);
    expect(answer(await add(ana, next.id, 'push-up', 0, id))).toEqual(NOT_FOUND);
    expect(await current(ana)).toEqual(next);
  });

  it('go to one of two workouts that send the same id at the same moment', async () => {
    const { app, db, ana } = await setUp();
    const bob = await signIn(app, 'bob');
    const [hers, his] = [await start(ana), await start(bob)];
    const id = randomUUID();
    const responses = await Promise.all([
      add(ana, hers.id, 'push-up', 0, id),
      add(bob, his.id, 'push-up', 0, id),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 404]);
    expect(await db.$count(workoutBlocks)).toBe(1);
  });

  it.each([
    ['an unknown exercise', { exerciseId: 'no-such-exercise', position: 0 }],
    ['one measured by distance and time', { exerciseId: 'elliptical', position: 0 }],
    ['a negative position', { exerciseId: 'push-up', position: -1 }],
    ['no position', { exerciseId: 'push-up' }],
    ['no id', { id: undefined, exerciseId: 'push-up', position: 0 }],
  ])('are not added with %s', async (_name, given) => {
    const { ana } = await setUp();
    const workout = await start(ana);
    const body = { id: randomUUID(), ...given };
    expect(answer(await ana('POST', `/api/workouts/${workout.id}/blocks`, body))).toEqual(VALIDATION);
    expect(await current(ana)).toEqual(workout);
  });

  it('are at most 50', async () => {
    const { db, ana } = await setUp();
    const { id } = await start(ana);
    const exerciseId = 'push-up';
    await db.insert(workoutBlocks).values(
      Array.from({ length: 49 }, (_, position) => ({
        workoutId: id,
        position,
        restSeconds: 90,
        exerciseId,
        originalExerciseId: exerciseId,
      })),
    );
    const last = randomUUID();
    const full = ok<WorkoutView>(await add(ana, id, 'chin-ups', 50, last));
    expect(full.blocks).toHaveLength(50);
    expect(ok(await add(ana, id, 'chin-ups', 50, last))).toEqual(full);
    expect(answer(await add(ana, id, 'chin-ups'))).toEqual(VALIDATION);
  });

  it.each([
    [0, 2, 'BCA'],
    [2, 0, 'CAB'],
    [1, 1, 'ABC'],
    [0, 1, 'BAC'],
    [0, 99, 'BCA'],
  ])('move from %i to %i', async (from, position, order) => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat(), bench(), pushUp());
    const logged = await log(ana, workout.id, aSet(workout.blocks[0].id));
    const url = `/api/workouts/${workout.id}/blocks/${workout.blocks[from].id}`;
    const moved = ok<WorkoutView>(await ana('PATCH', url, { position }));
    expect(moved.blocks).toEqual([...order].map((letter) => logged.blocks['ABC'.indexOf(letter)]));
    expect(await current(ana)).toEqual(moved);
    expect(answer(await ana('PATCH', url, { position: -1 }))).toEqual(VALIDATION);
  });

  it('are removed with their sets, and leave the program alone', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    const logged = await log(ana, workout.id, aSet(workout.blocks[1].id, { exerciseId: 'barbell-bench-press' }));
    await log(ana, workout.id, aSet(workout.blocks[0].id));
    const url = `/api/workouts/${workout.id}/blocks/${workout.blocks[0].id}`;
    const left = ok<WorkoutView>(await ana('DELETE', url));
    expect(left.blocks).toEqual([logged.blocks[1]]);
    expect(ok(await ana('DELETE', url))).toEqual(left);
    expect(await db.$count(workoutSets)).toBe(1);
    expect(await readProgram(ana, view.id)).toEqual(view);
    // The gap that is left does not matter.
    expect(exerciseIds(ok(await add(ana, workout.id, 'push-up', 1)))).toEqual(['barbell-bench-press', 'push-up']);
  });
});

describe('a swap for today', () => {
  it('hides the target and leaves the program alone', async () => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    const swapped = ok<WorkoutView>(await swap(ana, workout, 0, 'push-up'));
    expect(swapped.blocks).toEqual([
      { ...workout.blocks[0], exerciseId: 'push-up', swapped: true, target: null },
      workout.blocks[1],
    ]);
    expect(await current(ana)).toEqual(swapped);
    expect(await readProgram(ana, view.id)).toEqual(view);
  });

  it('is undone by swapping back', async () => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const before = await db.select().from(workoutBlocks);
    ok(await swap(ana, workout, 0, 'push-up'));
    ok(await swap(ana, workout, 0, 'front-plank'));
    expect(ok(await swap(ana, workout, 0, 'barbell-squat'))).toEqual(workout);
    expect(await db.select().from(workoutBlocks)).toEqual(before);
  });

  it('works on an added block, which has no target either way', async () => {
    const { ana } = await setUp();
    const { id } = await start(ana);
    const workout = ok<WorkoutView>(await add(ana, id, 'push-up'));
    expect(ok<WorkoutView>(await swap(ana, workout, 0, 'chin-ups')).blocks).toMatchObject([
      { exerciseId: 'chin-ups', swapped: true, target: null },
    ]);
    expect(ok(await swap(ana, workout, 0, 'push-up'))).toEqual(workout);
  });
});

describe('any swap', () => {
  it.each([false, true])('is refused on a block with sets, warm-ups too (permanent: %s)', async (permanent) => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    await log(ana, workout.id, aSet(workout.blocks[0].id, { warmUp: true }));
    const before = await everything(db);
    const response = await swap(ana, workout, 0, 'barbell-bench-press', permanent);
    expect(answer(response)).toEqual([409, { error: 'block_has_sets' }]);
    expect(await everything(db)).toEqual(before);
  });

  it.each([false, true])('can be sent again once it is done, also after a set (permanent: %s)', async (permanent) => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const exerciseId = 'barbell-bench-press';
    const swapped = ok(await swap(ana, workout, 0, exerciseId, permanent));
    const before = await everything(db);
    expect(ok(await swap(ana, workout, 0, exerciseId, permanent))).toEqual(swapped);
    expect(await everything(db)).toEqual(before);

    const logged = await log(ana, workout.id, aSet(workout.blocks[0].id, { exerciseId }));
    expect(ok(await swap(ana, workout, 0, exerciseId, permanent))).toEqual(logged);
    expect((await everything(db)).slice(0, 6)).toEqual(before.slice(0, 6));
  });

  it.each([false, true])('to the exercise a block came with changes nothing (permanent: %s)', async (permanent) => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const before = await everything(db);
    expect(ok(await swap(ana, workout, 0, 'barbell-squat', permanent))).toEqual(workout);
    expect(await everything(db)).toEqual(before);
  });

  it.each(['elliptical', 'no-such-exercise'])('to %s is refused', async (exerciseId) => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const before = await everything(db);
    for (const permanent of [false, true]) {
      expect(answer(await swap(ana, workout, 0, exerciseId, permanent))).toEqual(VALIDATION);
    }
    expect(await everything(db)).toEqual(before);
  });

  it('has to say whether it is permanent', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const url = `/api/workouts/${workout.id}/blocks/${workout.blocks[0].id}/swap`;
    expect(answer(await ana('POST', url, { exerciseId: 'push-up' }))).toEqual(VALIDATION);
  });
});

describe('a permanent swap', () => {
  /** Brings a target to where the rules could have taken it. */
  const setTarget = (db: Db, targetId: string, weightG: number, missCount: number) =>
    db.transaction((tx) =>
      writeTargetState(tx, targetId, {
        rule: 'weight_every_time',
        stepG: 5000,
        values: reps(5, 5, 5, weightG),
        missCount,
      }),
    );

  it('gives the planned block and the workout a new target', async () => {
    const { db, ana } = await setUp();
    const view = await activate(ana, program([[squat(60_000, { restSeconds: 150 }), bench()]]));
    const old = view.plannedWorkouts[0].blocks[0];
    await setTarget(db, old.targetId, 70_000, 2);
    const before = await readProgram(ana, view.id);
    const workout = await start(ana, view.id);

    const swapped = ok<WorkoutView>(await swap(ana, workout, 0, 'dumbbell-bench-press', true));

    const exerciseId = 'dumbbell-bench-press';
    expect(swapped.blocks).toEqual([
      { ...workout.blocks[0], exerciseId, swapped: false, target: reps(5, 5, 5, null) },
      workout.blocks[1],
    ]);
    const after = await readProgram(ana, view.id);
    const { targetId } = after.plannedWorkouts[0].blocks[0];
    const state = { rule: 'weight_every_time', stepG: 1000, values: reps(5, 5, 5, null), missCount: 0 } as const;
    const expected = structuredClone(before);
    expected.version += 1;
    Object.assign(expected.plannedWorkouts[0].blocks[0], { ...state, exerciseId, targetId });
    expect(after).toEqual(expected);
    expect(targetId).not.toBe(old.targetId);
    // Nobody uses the old target any more.
    expect(await db.$count(targets)).toBe(2);
    const [row] = await db.select().from(workoutBlocks).where(eq(workoutBlocks.id, workout.blocks[0].id));
    expect(row).toMatchObject({ plannedBlockId: old.id, targetId, targetSnapshot: state });
    // The program can still be saved as it is.
    ok(await ana('PUT', `/api/programs/${view.id}`, after));
  });

  it('keeps the seconds of a hold', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, block('front-plank', hold(3, 45, 5000)));
    expect(ok<WorkoutView>(await swap(ana, workout, 0, 'dead-hang', true)).blocks).toMatchObject([
      { exerciseId: 'dead-hang', swapped: false, target: hold(3, 45, null) },
    ]);
  });

  it('leaves the other days on the old target', async () => {
    const { ana } = await setUp();
    const view = await activate(ana, program([[squat()], [squat(), bench()]]));
    const workout = await start(ana, view.id);
    ok(await swap(ana, workout, 0, 'barbell-bench-press', true));
    const after = await readProgram(ana, view.id);
    expect(after.plannedWorkouts[1]).toEqual(view.plannedWorkouts[1]);
    expect(after.plannedWorkouts[0].blocks[0]).toMatchObject({
      exerciseId: 'barbell-bench-press',
      values: reps(5, 5, 5, null),
    });
  });

  it('can follow a swap for today, and be followed by one', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    ok(await swap(ana, workout, 0, 'push-up'));
    const permanent = ok<WorkoutView>(await swap(ana, workout, 0, 'barbell-bench-press', true));
    expect(permanent.blocks[0]).toMatchObject({ swapped: false, target: reps(5, 5, 5, null) });
    expect(ok<WorkoutView>(await swap(ana, workout, 0, 'barbell-squat')).blocks[0]).toMatchObject({
      swapped: true,
      target: null,
    });
    expect(ok(await swap(ana, workout, 0, 'barbell-bench-press'))).toEqual(permanent);
  });

  it('back to the exercise the program still has restores the target', async () => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const before = await everything(db);
    ok(await swap(ana, workout, 0, 'push-up'));
    expect(ok(await swap(ana, workout, 0, 'barbell-squat', true))).toEqual(workout);
    expect(await everything(db)).toEqual(before);
  });

  it('needs an exercise that is measured alike', async () => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const before = await everything(db);
    const response = await swap(ana, workout, 0, 'front-plank', true);
    expect(answer(response)).toEqual([400, { error: 'measure_mismatch' }]);
    expect(await everything(db)).toEqual(before);
  });

  it('makes an earlier swap for today permanent, also when it has sets', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    const exerciseId = 'barbell-bench-press';
    ok(await swap(ana, workout, 0, exerciseId));
    const logged = await log(ana, workout.id, aSet(workout.blocks[0].id, { exerciseId }));

    const permanent = ok<WorkoutView>(await swap(ana, workout, 0, exerciseId, true));

    expect(permanent.blocks).toEqual([{ ...logged.blocks[0], swapped: false, target: reps(5, 5, 5, null) }]);
    const [planned] = (await readProgram(ana, view.id)).plannedWorkouts[0].blocks;
    expect(planned).toMatchObject({ exerciseId, stepG: 2500, values: reps(5, 5, 5, null), missCount: 0 });
    expect(await db.select().from(workoutBlocks)).toMatchObject([{ targetId: planned.targetId }]);
    expect(ok(await swap(ana, workout, 0, exerciseId, true))).toEqual(permanent);
    expect((await readProgram(ana, view.id)).version).toBe(view.version + 1);
  });

  it('changes nothing when the program was already edited to the exercise swapped in', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    const swapped = ok(await swap(ana, workout, 0, 'barbell-bench-press'));
    const edited = structuredClone(view);
    edited.plannedWorkouts[0].blocks[0].exerciseId = 'barbell-bench-press';
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    const before = await everything(db);
    expect(ok(await swap(ana, workout, 0, 'barbell-bench-press', true))).toEqual(swapped);
    expect(await everything(db)).toEqual(before);
  });

  it('joins the target that another day has for the same exercise, sets and reps', async () => {
    const { db, ana } = await setUp();
    const benchOf5 = { ...squat(40_000), exerciseId: 'barbell-bench-press' };
    const view = await activate(ana, program([[squat()], [benchOf5, bench()]]));
    const joined = view.plannedWorkouts[1].blocks[0];
    await setTarget(db, joined.targetId, 45_000, 2);
    const before = await readProgram(ana, view.id);
    const workout = await start(ana, view.id);

    const swapped = ok<WorkoutView>(await swap(ana, workout, 0, 'barbell-bench-press', true));

    expect(swapped.blocks[0]).toMatchObject({ swapped: false, target: reps(5, 5, 5, 45_000) });
    const state = { rule: 'weight_every_time', stepG: 5000, values: reps(5, 5, 5, 45_000), missCount: 2 } as const;
    const after = await readProgram(ana, view.id);
    expect(after.version).toBe(before.version + 1);
    expect(after.plannedWorkouts[1]).toEqual(before.plannedWorkouts[1]);
    expect(after.plannedWorkouts[0].blocks[0]).toMatchObject({ ...state, targetId: joined.targetId });
    expect(await db.$count(targets)).toBe(2);
    expect(await db.select().from(workoutBlocks)).toMatchObject([{ targetId: joined.targetId, targetSnapshot: state }]);
    ok(await ana('PUT', `/api/programs/${view.id}`, after));
  });

  it('on two days, one after the other, gives them one target', async () => {
    const { db, clock, ana } = await setUp();
    const view = await activate(ana, program([[squat()], [squat()]]));
    const first = await start(ana, view.id);
    ok(await swap(ana, first, 0, 'barbell-bench-press', true));
    await finish(db, first.id, clock.now());
    ok(await ana('POST', `/api/programs/${view.id}/skip`, { plannedWorkoutId: view.nextPlannedWorkoutId }));
    ok(await swap(ana, await start(ana, view.id), 0, 'barbell-bench-press', true));
    const [a, b] = (await readProgram(ana, view.id)).plannedWorkouts.map((planned) => planned.blocks[0].targetId);
    expect(b).toBe(a);
    expect(await db.$count(targets)).toBe(1);
  });

  it('works on a target the rules took past what a person may type', async () => {
    const { db, ana } = await setUp();
    const view = await activate(ana, program([[pushUp()]]));
    const past = { rule: 'reps_then_weight', stepG: 0, values: reps(3, 104, 104), missCount: 0 } as const;
    await db.transaction((tx) => writeTargetState(tx, view.plannedWorkouts[0].blocks[0].targetId, past));
    const workout = await start(ana, view.id);
    const swapped = ok<WorkoutView>(await swap(ana, workout, 0, 'archer-push-up', true));
    expect(swapped.blocks[0].target).toEqual(reps(3, 104, 104));
    ok(await ana('PUT', `/api/programs/${view.id}`, await readProgram(ana, view.id)));
  });

  it('is refused when the planned workout would have the same block twice', async () => {
    const { db, ana } = await setUp();
    const { workout } = await startWith(ana, squat(), { ...squat(), exerciseId: 'barbell-bench-press' });
    const before = await everything(db);
    const response = await swap(ana, workout, 0, 'barbell-bench-press', true);
    expect(answer(response)).toEqual([400, { error: 'duplicate_block' }]);
    expect(await everything(db)).toEqual(before);
  });

  it('is refused on an added block', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const added = ok<WorkoutView>(await add(ana, workout.id, 'push-up'));
    expect(answer(await swap(ana, added, 0, 'chin-ups', true))).toEqual(VALIDATION);
    ok(await swap(ana, added, 0, 'chin-ups'));
    expect(answer(await swap(ana, added, 0, 'chin-ups', true))).toEqual(VALIDATION);
  });

  it('is refused when the program no longer has that block or exercise', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    const edited = structuredClone(view);
    const [first] = edited.plannedWorkouts[0].blocks;
    edited.plannedWorkouts[0].blocks = [{ ...first, exerciseId: 'barbell-bench-press' }];
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    const before = await everything(db);

    expect(answer(await swap(ana, workout, 0, 'dumbbell-bench-press', true))).toEqual(CHANGED);
    expect(answer(await swap(ana, workout, 1, 'dumbbell-bench-press', true))).toEqual(CHANGED);
    expect(await everything(db)).toEqual(before);

    expect((await ana('DELETE', `/api/programs/${view.id}`)).statusCode).toBe(204);
    expect(answer(await swap(ana, workout, 0, 'dumbbell-bench-press', true))).toEqual(CHANGED);
    ok(await swap(ana, workout, 0, 'dumbbell-bench-press'));
    expect(answer(await swap(ana, workout, 0, 'dumbbell-bench-press', true))).toEqual(CHANGED);
  });

  it('takes the sets and reps the program has now', async () => {
    const { ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    const edited = structuredClone(view);
    edited.plannedWorkouts[0].blocks[0].values = reps(3, 6, 6, 50_000);
    ok(await ana('PUT', `/api/programs/${view.id}`, edited));
    const swapped = ok<WorkoutView>(await swap(ana, workout, 0, 'barbell-bench-press', true));
    expect(swapped.blocks[0].target).toEqual(reps(3, 6, 6, null));
  });
});

describe('last time', () => {
  /** A finished one-off with these sets of one exercise, a minute after the one before. */
  async function past(
    { db, clock, ana }: Awaited<ReturnType<typeof setUp>>,
    exerciseId: string,
    sets: Array<Partial<SetInput>>,
  ) {
    const { id } = await start(ana);
    const { blocks } = ok<WorkoutView>(await add(ana, id, exerciseId));
    for (const set of sets) {
      clock.advance(1);
      await log(ana, id, aSet(blocks[0].id, { exerciseId, ...set }));
    }
    clock.advance(60);
    await finish(db, id, clock.now());
  }
  const lastReps = (workout: WorkoutView) => workout.blocks.map((one) => one.lastSets.map((set) => set.reps));

  it('shows the working sets of the latest finished workout that has any', async () => {
    const all = await setUp();
    const { ana } = all;
    await past(all, 'barbell-squat', [{ reps: 1 }]);
    await past(all, 'barbell-bench-press', [{ reps: 9 }]);
    await past(all, 'barbell-squat', [{ reps: 10, warmUp: true }, { reps: 5 }, { reps: 4 }]);
    await past(all, 'barbell-squat', [{ reps: 11, warmUp: true }]);
    await past(all, 'barbell-squat', []);

    const { workout } = await startWith(ana, squat(), bench(), pushUp());
    expect(lastReps(workout)).toEqual([[5, 4], [9], []]);
    expect(workout.blocks[0].lastSets[0]).toEqual({
      id: expect.any(String),
      position: 0,
      reps: 5,
      seconds: null,
      weightG: 60_000,
      warmUp: false,
      loggedAt: expect.stringMatching(/^2026-12-23T.*Z$/),
    });
    expect(await current(ana)).toEqual(workout);
  });

  it('has the sets in order of position', async () => {
    const all = await setUp();
    await past(all, 'barbell-squat', [{ reps: 2, position: 1 }, { reps: 1, position: 0 }]);
    expect(lastReps((await startWith(all.ana, squat())).workout)).toEqual([[1, 2]]);
  });

  it('ignores the workout in progress and other people', async () => {
    const all = await setUp();
    const bob = await signIn(all.app, 'bob');
    await past({ ...all, ana: bob }, 'barbell-squat', [{ reps: 9 }]);
    const { workout } = await startWith(all.ana, squat());
    expect(lastReps(await log(all.ana, workout.id, aSet(workout.blocks[0].id)))).toEqual([[]]);
  });

  it('is that of the exercise swapped in', async () => {
    const all = await setUp();
    await past(all, 'barbell-bench-press', [{ reps: 9 }]);
    const { workout } = await startWith(all.ana, squat());
    expect(lastReps(ok(await swap(all.ana, workout, 0, 'barbell-bench-press')))).toEqual([[9]]);
  });
});

describe('discarding a workout', () => {
  it('removes it and leaves the program where it was', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat());
    await log(ana, workout.id, aSet(workout.blocks[0].id));
    const before = await programRows(db);

    const response = await ana('DELETE', `/api/workouts/${workout.id}`);

    expect([response.statusCode, response.body]).toEqual([204, '']);
    expect(await current(ana)).toBeNull();
    expect(await everything(db)).toEqual([...before, [], [], []]);
    expect((await start(ana, view.id)).name).toBe('A');
  });
});

describe('a finished workout', () => {
  it('cannot be changed or discarded', async () => {
    const { db, clock, ana } = await setUp();
    const { workout } = await startWith(ana, squat(), bench());
    const blockId = workout.blocks[0].id;
    const setId = randomUUID();
    ok(await put(ana, workout.id, setId, aSet(blockId)));
    await finish(db, workout.id, clock.now());
    const before = await everything(db);

    const url = `/api/workouts/${workout.id}`;
    const calls = [
      ['PUT', `${url}/sets/${setId}`, aSet(blockId, { reps: 1 })],
      ['PUT', `${url}/sets/${randomUUID()}`, aSet(blockId)],
      ['DELETE', `${url}/sets/${setId}`],
      ['POST', `${url}/blocks`, { id: randomUUID(), exerciseId: 'push-up', position: 0 }],
      ['PATCH', `${url}/blocks/${blockId}`, { position: 1 }],
      ['DELETE', `${url}/blocks/${blockId}`],
      ['POST', `${url}/blocks/${workout.blocks[1].id}/swap`, { exerciseId: 'push-up', permanent: false }],
      ['POST', `${url}/blocks/${workout.blocks[1].id}/swap`, { exerciseId: 'barbell-squat', permanent: true }],
      ['DELETE', url],
    ] as const;
    for (const [method, path, payload] of calls) {
      expect(answer(await ana(method, path, payload)), `${method} ${path}`).toEqual(FINISHED);
    }
    expect(await everything(db)).toEqual(before);
    expect(await current(ana)).toBeNull();
  });
});

describe('changes at the same moment as one to the program', () => {
  it('wait for the program before they lock the workout', async () => {
    const { db, ana } = await setUp();
    const { program: view, workout } = await startWith(ana, squat(), bench());
    const [{ personId }] = await db.select().from(programs);
    const url = `/api/workouts/${workout.id}`;
    const changes = [
      [200, () => put(ana, workout.id, randomUUID(), aSet(workout.blocks[0].id))],
      [200, () => ana('PATCH', `${url}/blocks/${workout.blocks[0].id}`, { position: 1 })],
      [200, () => swap(ana, workout, 1, 'push-up', false)],
      [204, () => ana('DELETE', url)],
    ] as const;
    for (const [status, change] of changes) {
      const response = await db.transaction(async (tx) => {
        await lockProgram(tx, personId, view.id);
        const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        const sent = change();
        await vi.waitFor(async () => {
          const waiting = await db.execute(sql`select 1 from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`);
          expect(waiting).toHaveLength(1);
        });
        // Fails at once if the change already holds the workout, which could then deadlock.
        const rows = await tx.select().from(workouts).where(eq(workouts.id, workout.id)).for('update', { noWait: true });
        expect(rows).toHaveLength(1);
        // In an object, so that the transaction does not wait for the answer.
        return { sent };
      });
      expect((await response.sent).statusCode).toBe(status);
    }
    expect(await current(ana)).toBeNull();
  });

  it('all succeed while the program is deleted', async () => {
    const { ana } = await setUp();
    for (let round = 0; round < 5; round++) {
      const { program: view, workout } = await startWith(ana, squat(), bench(), pushUp());
      const url = `/api/workouts/${workout.id}`;
      const responses = await Promise.all([
        ana('PATCH', `${url}/blocks/${workout.blocks[0].id}`, { position: 2 }),
        ana('DELETE', `/api/programs/${view.id}`),
        swap(ana, workout, 1, 'push-up'),
        put(ana, workout.id, randomUUID(), aSet(workout.blocks[0].id)),
        ana('DELETE', `${url}/blocks/${workout.blocks[2].id}`),
      ]);
      expect(responses.map((response) => response.statusCode)).toEqual([200, 204, 200, 200, 200]);
      const left = await current(ana);
      expect(left).toMatchObject({ programId: null, blocks: [{ swapped: true }, { sets: [{ reps: 5 }] }] });
      expect((await ana('DELETE', url)).statusCode).toBe(204);
    }
  });
});
