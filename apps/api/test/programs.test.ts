import { randomUUID } from 'node:crypto';
import type { PlannedBlockInput, ProgramInput, ProgramList, ProgramView, TargetState } from '@topgym/shared';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import type { Db } from '../src/db/client';
import { exercises, plannedBlocks, plannedWorkouts, programs, targets } from '../src/db/schema';
import { seedExercises } from '../src/exercises/seed';
import { advanceProgram, raiseVersion, writeTargetState } from '../src/programs/service';
import { answer, bench, block, hold, program, reps, squat, VALIDATION } from './builders';
import { createTestApp, signIn, type Caller } from './helpers';

const abc = (weeks = 2) => program([[squat()], [bench()], [block('push-up', reps(3, 10, 10))]], { weeks });

async function setUp() {
  const { app, db } = await createTestApp();
  await seedExercises(db);
  return { app, db, ana: await signIn(app, 'ana') };
}

function viewOf(response: LightMyRequestResponse): ProgramView {
  expect(response.statusCode, response.body).toBe(200);
  return response.json();
}

/** Asks for a new program, as the browser does: with an id of its own making. */
const post = (call: Caller, input: ProgramInput, id: string = randomUUID()) =>
  call('POST', '/api/programs', { ...input, id });
const create = async (call: Caller, input: ProgramInput) => viewOf(await post(call, input));
const read = async (call: Caller, id: string) => viewOf(await call('GET', `/api/programs/${id}`));
/** Sends a view back, changed or not. The editor may do the same: what is not input is ignored. */
const save = async (call: Caller, view: ProgramView) => viewOf(await call('PUT', `/api/programs/${view.id}`, view));
const act = async (call: Caller, id: string, action: 'activate' | 'deactivate' | 'restart') =>
  viewOf(await call('POST', `/api/programs/${id}/${action}`));
const sendSkip = (call: Caller, id: string, plannedWorkoutId: string | null, week = 1) =>
  call('POST', `/api/programs/${id}/skip`, { plannedWorkoutId, week });
/** Skips whatever is next. */
const skip = async (call: Caller, id: string) => {
  const { nextPlannedWorkoutId, week } = await read(call, id);
  return viewOf(await sendSkip(call, id, nextPlannedWorkoutId, week));
};

/** Where a program stands, such as "week 1, B". */
function position(view: ProgramView): string {
  const next = view.plannedWorkouts.find((planned) => planned.id === view.nextPlannedWorkoutId);
  return `week ${view.week}, ${next?.name ?? 'nothing'}`;
}

/** The target id of each block, in program order. */
async function targetIds(db: Db, view: ProgramView): Promise<string[]> {
  const rows = await db.select({ id: plannedBlocks.id, targetId: plannedBlocks.targetId }).from(plannedBlocks);
  const byBlock = new Map(rows.map((row) => [row.id, row.targetId]));
  return view.plannedWorkouts.flatMap((planned) => planned.blocks.map(({ id }) => byBlock.get(id)!));
}

/** The weight of the first block of each planned workout. */
const weights = (view: ProgramView) => view.plannedWorkouts.map((planned) => planned.blocks[0].values.weightG);

/** Writes a target the way a finished workout does. */
async function setTarget(db: Db, targetId: string, change: Partial<TargetState>): Promise<void> {
  const [{ rule, stepG, values, missCount }] = await db.select().from(targets).where(eq(targets.id, targetId));
  await db.transaction((tx) => writeTargetState(tx, targetId, { rule, stepG, values, missCount, ...change }));
}

const everything = async (db: Db) => [
  await db.select().from(programs).orderBy(programs.id),
  await db.select().from(plannedWorkouts).orderBy(plannedWorkouts.id),
  await db.select().from(plannedBlocks).orderBy(plannedBlocks.id),
  await db.select().from(targets).orderBy(targets.id),
];

describe('creating and reading programs', () => {
  it('answers with what was sent, and reads it back', async () => {
    const { ana } = await setUp();
    const input = program([[squat(), block('front-plank', hold(3, 45))], [bench(null)]]);

    const created = await create(ana, input);

    expect(created).toEqual({
      id: expect.any(String),
      name: 'Strength',
      weeks: 2,
      version: 1,
      status: 'inactive',
      week: 1,
      nextPlannedWorkoutId: null,
      plannedWorkouts: input.plannedWorkouts.map((planned) => ({
        ...planned,
        id: expect.any(String),
        blocks: planned.blocks.map((sent) => ({
          ...sent,
          id: expect.any(String),
          targetId: expect.any(String),
          missCount: 0,
        })),
      })),
    });
    expect(await read(ana, created.id)).toEqual(created);
  });

  it('needs an id from the browser', async () => {
    const { db, ana } = await setUp();
    for (const id of [undefined, 'program-1']) {
      expect(answer(await ana('POST', '/api/programs', { ...abc(), id }))).toEqual(VALIDATION);
    }
    expect(await db.$count(programs)).toBe(0);
  });

  it('creates a program once, however often it is asked with the same id', async () => {
    const { db, ana } = await setUp();
    const id = randomUUID();
    const created = viewOf(await post(ana, abc(), id));
    expect(created.id).toBe(id);
    const active = await act(ana, id, 'activate');
    const before = await everything(db);

    // The answer was lost, so it is sent again; the program is not made or changed a second time.
    expect(viewOf(await post(ana, abc(), id.toUpperCase()))).toEqual(active);
    expect(viewOf(await post(ana, program([[bench()]], { name: 'Arms' }), id))).toEqual(active);
    expect(await everything(db)).toEqual(before);
  });

  it('creates it once when it is asked twice at the same moment', async () => {
    const { db, ana } = await setUp();
    const id = randomUUID();
    const answers = await Promise.all(Array.from({ length: 4 }, () => post(ana, abc(), id)));
    const [first, ...others] = answers.map(viewOf);
    for (const other of others) expect(other).toEqual(first);
    expect(first.plannedWorkouts).toHaveLength(3);
    expect(await db.$count(programs)).toBe(1);
    expect(await db.$count(plannedWorkouts)).toBe(3);
  });

  it('answers 404 when the id is that of someone else', async () => {
    const { app, db, ana } = await setUp();
    const bob = await signIn(app, 'bob');
    const { id } = await create(ana, abc());
    const before = await everything(db);
    expect(answer(await post(bob, abc(), id))).toEqual([404, { error: 'not_found' }]);
    expect(await everything(db)).toEqual(before);
  });

  it('lists your own programs by name', async () => {
    const { app, ana } = await setUp();
    const bob = await signIn(app, 'bob');
    const strength = await create(ana, abc());
    const arms = await create(ana, program([[bench()]], { name: 'Arms' }));
    await create(bob, abc());

    const list: ProgramList = (await ana('GET', '/api/programs')).json();
    expect(list).toEqual({ programs: [arms, strength] });
  });

  it('answers 401 without a sign-in', async () => {
    const { app } = await setUp();
    const response = await app.inject({ url: '/api/programs' });
    expect(answer(response)).toEqual([401, { error: 'unauthenticated' }]);
  });

  it('deletes a program with everything in it, and nothing else', async () => {
    const { db, ana } = await setUp();
    const kept = await create(ana, abc());
    const before = await everything(db);
    const { id } = await create(ana, abc());
    await act(ana, id, 'activate');

    expect((await ana('DELETE', `/api/programs/${id}`)).statusCode).toBe(204);

    expect(await everything(db)).toEqual(before);
    expect((await ana('GET', `/api/programs/${id}`)).statusCode).toBe(404);
    expect(await read(ana, kept.id)).toEqual(kept);
  });
});

describe("another person's program", () => {
  it('answers 404 on every route and stays as it was', async () => {
    const { app, db, ana } = await setUp();
    const view = await create(ana, abc());
    await act(ana, view.id, 'activate');
    const bob = await signIn(app, 'bob');
    const before = await everything(db);

    const url = `/api/programs/${view.id}`;
    const calls = [
      ['GET', url],
      ['PUT', url, { ...view, version: 2 }],
      ['DELETE', url],
      ['POST', `${url}/activate`],
      ['POST', `${url}/deactivate`],
      ['POST', `${url}/skip`, { plannedWorkoutId: view.plannedWorkouts[0].id, week: 1 }],
      ['POST', `${url}/restart`],
    ] as const;
    for (const [method, path, payload] of calls) {
      expect(answer(await bob(method, path, payload)), `${method} ${path}`).toEqual([404, { error: 'not_found' }]);
    }
    expect(await everything(db)).toEqual(before);
  });

  it('cannot be reached through the ids in a body', async () => {
    const { app, db, ana } = await setUp();
    const bob = await signIn(app, 'bob');
    const hers = await create(ana, abc());
    const own = await create(bob, abc());
    const second = await create(bob, abc());
    const before = await everything(db);

    for (const [whose, other] of [['hers', hers], ['own, but of another program', second]] as const) {
      const withWorkout = structuredClone(own);
      withWorkout.plannedWorkouts[0].id = other.plannedWorkouts[0].id;
      const withBlock = structuredClone(own);
      withBlock.plannedWorkouts[0].blocks[0].id = other.plannedWorkouts[0].blocks[0].id;
      for (const body of [withWorkout, withBlock]) {
        expect(answer(await bob('PUT', `/api/programs/${own.id}`, body)), whose).toEqual(VALIDATION);
      }
    }
    // The contents of a new program have no ids yet.
    expect(answer(await post(bob, hers))).toEqual(VALIDATION);
    expect(await everything(db)).toEqual(before);
  });

  it('answers 404 for an id that could not be one', async () => {
    const { ana } = await setUp();
    expect((await ana('GET', '/api/programs/1')).statusCode).toBe(404);
    expect((await ana('GET', `/api/programs/${randomUUID()}`)).statusCode).toBe(404);
  });
});

describe('shared targets', () => {
  it('are shared by blocks with the same exercise, rule, sets and reps', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[squat()], [bench(), squat()]]));
    const [a, , b] = await targetIds(db, view);
    expect(b).toBe(a);
    expect(await db.$count(targets)).toBe(2);
    // The view says which blocks share one.
    expect(view.plannedWorkouts.map((planned) => planned.blocks.at(-1)!.targetId)).toEqual([a, a]);
  });

  it.each([
    ['sets and reps', block('barbell-squat', reps(3, 8, 12))],
    ['sets', squat(60_000, { values: reps(3, 5, 5, 60_000) })],
    ['the rule', squat(60_000, { rule: 'reps_then_weight' })],
    ['the exercise', { ...squat(), exerciseId: 'barbell-bench-press' }],
  ])('are not shared when %s differ', async (_name, other) => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[squat()], [other]]));
    const [a, b] = await targetIds(db, view);
    expect(b).not.toBe(a);
  });

  it('are shared by holds of the same length only', async () => {
    const { db, ana } = await setUp();
    const plank = (seconds: number) => [block('front-plank', hold(3, seconds))];
    const [a, b, c] = await targetIds(db, await create(ana, program([plank(45), plank(45), plank(60)])));
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it('are not shared between programs', async () => {
    const { db, ana } = await setUp();
    const [a] = await targetIds(db, await create(ana, program([[squat()]])));
    const [b] = await targetIds(db, await create(ana, program([[squat()]])));
    expect(b).not.toBe(a);
  });

  it('start with the first weight that is given', async () => {
    const { ana } = await setUp();
    const view = await create(ana, program([[squat(null)], [squat(60_000)], [squat(80_000)]]));
    expect(weights(view)).toEqual([60_000, 60_000, 60_000]);
  });

  it('refuse different steps', async () => {
    const { ana } = await setUp();
    const input = program([[squat()], [squat(60_000, { stepG: 5000 })]]);
    expect(answer(await post(ana, input))).toEqual(VALIDATION);
  });

  it('refuse the same scheme twice in one planned workout', async () => {
    const { ana } = await setUp();
    const input = program([[squat(60_000), bench(), squat(80_000)]]);
    expect(answer(await post(ana, input))).toEqual([400, { error: 'duplicate_block' }]);
  });
});

describe('changing a program', () => {
  it('gives one of two sharing days its own target and leaves the other', async () => {
    for (const changed of [0, 1]) {
      const { db, ana } = await setUp();
      const view = await create(ana, program([[squat()], [squat()]]));
      const [shared] = await targetIds(db, view);
      await setTarget(db, shared, { missCount: 2 });
      const edited = await read(ana, view.id);
      edited.plannedWorkouts[changed].blocks[0].values = reps(3, 5, 5, 50_000);

      const saved = await save(ana, edited);

      const ids = await targetIds(db, saved);
      const left = 1 - changed;
      expect(ids[left]).toBe(shared);
      expect(ids[changed]).not.toBe(shared);
      expect(saved.plannedWorkouts[left].blocks[0]).toMatchObject({ values: reps(5, 5, 5, 60_000), missCount: 2 });
      expect(saved.plannedWorkouts[changed].blocks[0]).toMatchObject({ values: reps(3, 5, 5, 50_000), missCount: 0 });
      expect(await db.$count(targets)).toBe(2);
    }
  });

  it('gives days that change alike one new target together', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[squat()], [squat()]]));
    for (const planned of view.plannedWorkouts) planned.blocks[0].values = reps(3, 5, 5, 60_000);
    const [a, b] = await targetIds(db, await save(ana, view));
    expect(b).toBe(a);
    expect(await db.$count(targets)).toBe(1);
  });

  it('puts a changed block on the target that already has its scheme, wherever that is', async () => {
    for (const changed of [0, 1]) {
      const { db, ana } = await setUp();
      const days = [[squat()], [squat()]];
      days[changed] = [block('barbell-squat', reps(3, 8, 12, 40_000))];
      const view = await create(ana, program(days));
      const kept = (await targetIds(db, view))[1 - changed];
      await setTarget(db, kept, { missCount: 2 });
      const edited = await read(ana, view.id);
      Object.assign(edited.plannedWorkouts[changed].blocks[0], squat(40_000));

      const saved = await save(ana, edited);

      expect(await targetIds(db, saved)).toEqual([kept, kept]);
      expect(weights(saved)).toEqual([60_000, 60_000]);
      expect(saved.plannedWorkouts[changed].blocks[0].missCount).toBe(2);
      expect(await db.$count(targets)).toBe(1);
    }
  });

  describe('when the rules have made two targets identical', () => {
    const plank = (seconds: number, weightG: number, stepG = 2500) =>
      block('front-plank', hold(3, seconds, weightG), { stepG });

    /** Two planks, the first of which the rules then bring to the length of the second. */
    async function identical(days: PlannedBlockInput[][]) {
      const { db, ana } = await setUp();
      const { id } = await create(ana, program(days));
      const [first, second] = await targetIds(db, await read(ana, id));
      await setTarget(db, first, { values: hold(3, 35, 5000), missCount: 1 });
      await setTarget(db, second, { missCount: 2 });
      return { db, ana, view: await read(ana, id), first, second };
    }

    it.each([
      ['on different days', [[plank(30, 5000)], [plank(35, 10_000)]]],
      ['on different days, with different steps', [[plank(30, 5000)], [plank(35, 10_000, 1000)]]],
      ['in one planned workout', [[plank(30, 5000), plank(35, 10_000)]]],
      ['in one planned workout, with different steps', [[plank(30, 5000), plank(35, 10_000, 1000)]]],
    ])('leaves both as they are %s', async (_name, days) => {
      const { ana, view, first, second } = await identical(days);
      expect(first).not.toBe(second);
      const saved = await save(ana, { ...view, name: 'Renamed' });
      expect(saved).toEqual({ ...view, name: 'Renamed', version: view.version + 1 });
    });

    it('puts a new block on the first of them', async () => {
      const { db, ana, view, first, second } = await identical([[plank(30, 5000)], [plank(35, 10_000)]]);
      const body = { ...view, plannedWorkouts: [...view.plannedWorkouts, { name: 'C', blocks: [plank(35, 5000)] }] };
      const saved = viewOf(await ana('PUT', `/api/programs/${view.id}`, body));
      expect(await targetIds(db, saved)).toEqual([first, second, first]);
    });
  });

  it('refuses one target twice in a planned workout, and different steps on one target', async () => {
    const { ana } = await setUp();
    const view = await create(ana, program([[squat(), bench()], [squat()]]));
    const url = `/api/programs/${view.id}`;
    const [a, b] = view.plannedWorkouts;
    const moved = { ...view, plannedWorkouts: [{ ...a, blocks: [...a.blocks, ...b.blocks] }] };
    expect(answer(await ana('PUT', url, moved))).toEqual([400, { error: 'duplicate_block' }]);
    const otherStep = { ...b, blocks: [{ ...b.blocks[0], stepG: 5000 }] };
    expect(answer(await ana('PUT', url, { ...view, plannedWorkouts: [a, otherStep] }))).toEqual(VALIDATION);
  });

  describe('of the weight on a shared target', () => {
    /** Two days that share a target the rules took to 70 kg with one miss. */
    async function sharing() {
      const { db, ana } = await setUp();
      const { id } = await create(ana, program([[squat()], [squat()]]));
      const [target] = await targetIds(db, await read(ana, id));
      await setTarget(db, target, { values: reps(5, 5, 5, 70_000), missCount: 1 });
      return { ana, view: await read(ana, id) };
    }

    it.each<[string, Array<number | null>, number | null, number]>([
      ['the first day only', [80_000, 70_000], 80_000, 0],
      ['the second day only', [70_000, 80_000], 80_000, 0],
      ['both days, differently', [75_000, 80_000], 75_000, 0],
      ['neither day', [70_000, 70_000], 70_000, 1],
      ['one day, to no weight', [null, 70_000], 70_000, 1],
      ['both days, to no weight', [null, null], null, 0],
      ['one day, with the other cleared', [null, 80_000], 80_000, 0],
    ])('counts when it changes on %s', async (_name, sent, weightG, missCount) => {
      const { ana, view } = await sharing();
      sent.forEach((weight, day) => (view.plannedWorkouts[day].blocks[0].values.weightG = weight));
      const saved = await save(ana, view);
      expect(weights(saved)).toEqual([weightG, weightG]);
      expect(saved.plannedWorkouts.map((planned) => planned.blocks[0].missCount)).toEqual([missCount, missCount]);
    });

    it.each([
      [0, null],
      [0, 40_000],
      [2, null],
      [2, 40_000],
    ])('is taken over by a day added at place %i with weight %s', async (place, weightG) => {
      const { ana, view } = await sharing();
      const days: ProgramInput['plannedWorkouts'] = [...view.plannedWorkouts];
      days.splice(place, 0, { name: 'C', blocks: [squat(weightG)] });
      const saved = viewOf(await ana('PUT', `/api/programs/${view.id}`, { ...view, plannedWorkouts: days }));
      expect(weights(saved)).toEqual([70_000, 70_000, 70_000]);
      expect(saved.plannedWorkouts[place].blocks[0].missCount).toBe(1);
    });

    it('still changes by hand when a day is added with another weight', async () => {
      const { ana, view } = await sharing();
      view.plannedWorkouts[1].blocks[0].values.weightG = 80_000;
      const days = [{ name: 'C', blocks: [squat(40_000)] }, ...view.plannedWorkouts];
      const saved = viewOf(await ana('PUT', `/api/programs/${view.id}`, { ...view, plannedWorkouts: days }));
      expect(weights(saved)).toEqual([80_000, 80_000, 80_000]);
    });
  });

  it('gives a block with another exercise a new target', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[squat()]]));
    const [before] = await targetIds(db, view);
    await setTarget(db, before, { missCount: 2 });
    const edited = await read(ana, view.id);
    edited.plannedWorkouts[0].blocks[0].exerciseId = 'barbell-bench-press';

    const saved = await save(ana, edited);

    expect(await targetIds(db, saved)).not.toEqual([before]);
    expect(saved.plannedWorkouts[0].blocks[0]).toMatchObject({ exerciseId: 'barbell-bench-press', missCount: 0 });
    expect(saved.plannedWorkouts[0].blocks[0].id).toBe(view.plannedWorkouts[0].blocks[0].id);
  });

  it('resets the miss count only of targets whose values change', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[squat(), bench()]]));
    for (const id of await targetIds(db, view)) await setTarget(db, id, { missCount: 2 });
    const edited = await read(ana, view.id);
    edited.name = 'Renamed';
    edited.plannedWorkouts[0].blocks[0].values.weightG = 65_000;
    edited.plannedWorkouts[0].blocks[1].stepG = 5000;
    edited.plannedWorkouts[0].blocks[1].restSeconds = 120;

    const saved = await save(ana, edited);

    expect(saved.name).toBe('Renamed');
    expect(saved.plannedWorkouts[0].blocks).toMatchObject([
      { values: { weightG: 65_000 }, missCount: 0 },
      { stepG: 5000, restSeconds: 120, missCount: 2 },
    ]);
  });

  it('adds, moves and removes planned workouts and blocks, keeping the ids of the rest', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, abc());
    const [a, b, c] = view.plannedWorkouts;
    const added = { name: 'D', blocks: [block('front-plank', hold(3, 45))] };
    // B and its block go, C comes first with A's block after its own, A gets a new block.
    const body = {
      ...view,
      plannedWorkouts: [{ ...c, blocks: [c.blocks[0], a.blocks[0]] }, { ...a, blocks: [bench()] }, added],
    };

    const saved = viewOf(await ana('PUT', `/api/programs/${view.id}`, body));

    expect(saved.plannedWorkouts.map(({ id }) => id)).toEqual([c.id, a.id, expect.any(String)]);
    expect(saved.plannedWorkouts[0].blocks).toEqual([c.blocks[0], a.blocks[0]]);
    expect(saved.plannedWorkouts[1].blocks).toMatchObject([bench()]);
    expect(saved.plannedWorkouts[2]).toMatchObject(added);
    expect([a, b, c].map(({ id }) => id)).not.toContain(saved.plannedWorkouts[2].id);
    expect(await read(ana, view.id)).toEqual(saved);
    expect(await db.$count(plannedWorkouts)).toBe(3);
    expect(await db.$count(plannedBlocks)).toBe(4);
    expect(await db.$count(targets)).toBe(4);
  });

  it('refuses an id used twice', async () => {
    const { ana } = await setUp();
    const view = await create(ana, abc());
    const [a, b] = view.plannedWorkouts;
    const sameWorkout = { ...view, plannedWorkouts: [a, { ...b, id: a.id }] };
    const sameBlock = { ...view, plannedWorkouts: [a, { ...b, blocks: [{ ...b.blocks[0], id: a.blocks[0].id }] }] };
    for (const body of [sameWorkout, sameBlock]) {
      expect(answer(await ana('PUT', `/api/programs/${view.id}`, body))).toEqual(VALIDATION);
    }
  });

  it('is refused when it is based on an older version', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, abc());
    const url = `/api/programs/${view.id}`;
    const { version: _version, ...withoutVersion } = view;
    expect(answer(await ana('PUT', url, withoutVersion))).toEqual(VALIDATION);

    const saved = await save(ana, { ...view, name: 'First' });
    expect(saved.version).toBeGreaterThan(view.version);
    expect(answer(await ana('PUT', url, { ...view, name: 'Second' }))).toEqual([409, { error: 'program_changed' }]);
    expect(await read(ana, view.id)).toEqual(saved);

    // A finished workout raised a target meanwhile.
    const [target] = await targetIds(db, saved);
    await setTarget(db, target, { values: reps(5, 5, 5, 62_500) });
    expect(answer(await ana('PUT', url, saved))).toEqual([409, { error: 'program_changed' }]);
    expect((await read(ana, view.id)).plannedWorkouts[0].blocks[0].values.weightG).toBe(62_500);
  });

  it('happens once when the same version is saved twice at the same moment', async () => {
    const { ana } = await setUp();
    const view = await create(ana, abc());
    const responses = await Promise.all(
      ['One', 'Two', 'Three'].map((name) => ana('PUT', `/api/programs/${view.id}`, { ...view, name })),
    );
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409, 409]);
    const saved = responses.find((response) => response.statusCode === 200)!;
    expect(await read(ana, view.id)).toEqual(saved.json());
  });

  it('is as allowed in an inactive or finished program, and does not activate it', async () => {
    const { ana } = await setUp();
    const view = await create(ana, program([[squat()]], { weeks: 1 }));
    expect(await save(ana, { ...view, name: 'Renamed' })).toMatchObject({ name: 'Renamed', status: 'inactive' });
    await act(ana, view.id, 'activate');
    const finished = await skip(ana, view.id);
    expect(await save(ana, { ...finished, weeks: 5 })).toMatchObject({ weeks: 5, status: 'finished' });
  });
});

describe('what a program may hold', () => {
  const one = (changed: object) => program([[{ ...squat(), ...changed }]]);

  it.each<[string, ProgramInput]>([
    ['no name', { ...abc(), name: ' ' }],
    ['a name of 61 characters', { ...abc(), name: 'x'.repeat(61) }],
    ['a name with a null character', { ...abc(), name: 'a\u0000b' }],
    ['no weeks', abc(0)],
    ['53 weeks', abc(53)],
    ['no planned workouts', program([])],
    ['15 planned workouts', program(Array.from({ length: 15 }, () => [squat()]))],
    ['a planned workout without blocks', program([[]])],
    ['21 blocks', program([Array.from({ length: 21 }, (_, i) => block('barbell-squat', reps(3, i + 1, i + 1)))])],
    ['no sets', one({ values: reps(0, 5, 5) })],
    ['21 sets', one({ values: reps(21, 5, 5) })],
    ['no reps', one({ values: reps(5, 0, 0) })],
    ['101 reps', one({ values: reps(5, 101, 101) })],
    ['half a rep', one({ values: reps(5, 5.5, 5.5) })],
    ['4 seconds', program([[block('front-plank', hold(3, 4))]])],
    ['3601 seconds', program([[block('front-plank', hold(3, 3601))]])],
    ['a rest below 0', one({ restSeconds: -1 })],
    ['a rest of 601 seconds', one({ restSeconds: 601 })],
    ['a weight below 0', one({ values: reps(5, 5, 5, -1) })],
    ['a weight over 1,000,000 g', one({ values: reps(5, 5, 5, 1_000_001) })],
    ['a step below 0', one({ stepG: -1 })],
    ['a step over 50,000 g', one({ stepG: 50_001 })],
    ['a step of 0 on weight and reps', one({ stepG: 0 })],
    ['a rep range on weight every time', one({ values: reps(5, 5, 8) })],
    ['a rep range upside down', one({ rule: 'reps_then_weight', values: reps(3, 12, 8) })],
    ['weight every time on a hold', program([[block('front-plank', hold(3, 45), { rule: 'weight_every_time' })]])],
    ['a weight on an exercise that takes none', program([[block('archer-push-up', reps(3, 5, 8, 5000))]])],
    ['a weight on a hold that takes none', program([[block('abdominals-stretch-variation-one', hold(3, 45, 5000))]])],
    ['an unknown exercise', one({ exerciseId: 'no-such-exercise' })],
    ['a planned workout with an id', { ...abc(), plannedWorkouts: [{ id: randomUUID(), name: 'A', blocks: [squat()] }] }],
    ['a block with an id', one({ id: randomUUID() })],
  ])('refuses %s', async (_name, input) => {
    const { db, ana } = await setUp();
    expect(answer(await post(ana, input))).toEqual(VALIDATION);
    expect(await db.$count(programs)).toBe(0);
  });

  it.each([
    ['a hold on an exercise counted in reps', block('barbell-squat', hold(3, 45))],
    ['reps on an exercise that is held', block('front-plank', reps(3, 8, 12))],
    ['reps on an exercise measured by distance and time', block('steady-state-ride', reps(3, 8, 12))],
    ['a hold on an exercise measured by distance and time', block('steady-state-ride', hold(3, 45))],
  ])('refuses %s', async (_name, wrong) => {
    const { ana } = await setUp();
    const response = await post(ana, program([[wrong]]));
    expect(answer(response)).toEqual([400, { error: 'measure_mismatch' }]);
  });

  it.each([
    ['a step of 0 for progress by reps only', block('push-up', reps(3, 8, 12), { stepG: 0 })],
    ['added weight on a bodyweight exercise that takes it', block('chin-ups', reps(3, 5, 8, 5000))],
    ['added weight on a hold that takes it', block('front-plank', hold(3, 45, 5000))],
    ['a weight of assistance', block('assisted-dip-machine', reps(3, 8, 12, 20_000))],
    ['no weight chosen yet', squat(null)],
  ])('accepts %s', async (_name, right) => {
    const { ana } = await setUp();
    const view = await create(ana, program([[right]]));
    expect(view.plannedWorkouts[0].blocks[0]).toMatchObject(right);
  });

  it('checks a changed program the same way', async () => {
    const { ana } = await setUp();
    const view = await create(ana, program([[squat(), block('front-plank', hold(3, 45))]]));
    const refused: Array<[string, (body: ProgramView) => void]> = [
      ['validation', (body) => (body.plannedWorkouts[0].blocks[0].values = reps(5, 101, 101, 60_000))],
      ['validation', (body) => (body.plannedWorkouts[0].blocks[0].values = reps(21, 5, 5, 60_000))],
      ['validation', (body) => (body.plannedWorkouts[0].blocks[0].values.weightG = 1_000_001)],
      ['validation', (body) => (body.plannedWorkouts[0].blocks[1].values = hold(3, 3601))],
      ['validation', (body) => (body.plannedWorkouts[0].blocks[0].stepG = 0)],
      ['measure_mismatch', (body) => (body.plannedWorkouts[0].blocks[0].exerciseId = 'front-plank')],
      ['duplicate_block', (body) => body.plannedWorkouts[0].blocks.push(squat() as never)],
    ];
    for (const [error, change] of refused) {
      const body = structuredClone(view);
      change(body);
      expect(answer(await ana('PUT', `/api/programs/${view.id}`, body))).toEqual([400, { error }]);
    }
    expect(await read(ana, view.id)).toEqual(view);
  });

  it('accepts a program at every maximum, new and changed', async () => {
    const { db, ana } = await setUp();
    const rows = await db.select().from(exercises);
    const longest = rows
      .filter((row) => row.measure === 'weight_reps')
      .sort((a, b) => b.id.length - a.id.length)
      .slice(0, 19);
    const day = [
      block('front-plank', hold(20, 3600, 1_000_000), { restSeconds: 600, stepG: 50_000 }),
      ...longest.map(({ id }) => block(id, reps(20, 100, 100, 1_000_000), { restSeconds: 600, stepG: 50_000 })),
    ];
    const largest = {
      name: '💪'.repeat(30),
      weeks: 52,
      plannedWorkouts: Array.from({ length: 14 }, () => ({ name: '💪'.repeat(30), blocks: day })),
    };

    const created = await create(ana, largest);
    expect(created).toMatchObject(largest);
    // Past the 64 KB that other requests are held to.
    expect(Buffer.byteLength(JSON.stringify(created))).toBeGreaterThan(64 * 1024);
    expect(await save(ana, created)).toEqual({ ...created, version: 2 });
  });

  it('lets a target the rules took past a limit be sent back, also in a copied block', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[block('push-up', reps(3, 100, 100))], [block('front-plank', hold(3, 5))]]));
    const [pushUp, plank] = await targetIds(db, view);
    await setTarget(db, pushUp, { values: reps(3, 101, 101) });
    await setTarget(db, plank, { values: hold(3, 4) });
    const edited = await read(ana, view.id);
    expect(edited.plannedWorkouts[0].blocks[0].values).toEqual(reps(3, 101, 101));

    const copy = { name: 'C', blocks: [block('push-up', reps(3, 101, 101))] };
    const body = { ...edited, name: 'Renamed', plannedWorkouts: [...edited.plannedWorkouts, copy] };
    const saved = viewOf(await ana('PUT', `/api/programs/${view.id}`, body));
    expect(await targetIds(db, saved)).toEqual([pushUp, plank, pushUp]);

    const further = structuredClone(saved);
    for (const day of [0, 2]) further.plannedWorkouts[day].blocks[0].values = reps(3, 102, 102);
    expect(answer(await ana('PUT', `/api/programs/${view.id}`, further))).toEqual(VALIDATION);
  });
});

describe('the position in a program', () => {
  it('starts at week 1, A and moves through every week until the program is finished', async () => {
    const { ana } = await setUp();
    const { id } = await create(ana, abc());
    const positions = [position(await act(ana, id, 'activate'))];
    for (let i = 0; i < 5; i++) positions.push(position(await skip(ana, id)));
    expect(positions).toEqual(['week 1, A', 'week 1, B', 'week 1, C', 'week 2, A', 'week 2, B', 'week 2, C']);

    const finished = await skip(ana, id);
    expect(finished).toMatchObject({ status: 'finished', week: 2, nextPlannedWorkoutId: null });
  });

  it('skips once when the same planned workout is skipped twice', async () => {
    const { ana } = await setUp();
    const { id } = await create(ana, abc());
    const { nextPlannedWorkoutId: a } = await act(ana, id, 'activate');

    const responses = await Promise.all([sendSkip(ana, id, a), sendSkip(ana, id, a)]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const refused = responses.find((response) => response.statusCode === 409)!;
    expect(refused.json()).toEqual({ error: 'program_changed' });
    expect(position(await read(ana, id))).toBe('week 1, B');
    for (const body of [{}, { plannedWorkoutId: a }, { week: 1 }, { plannedWorkoutId: a, week: 0 }]) {
      expect(answer(await ana('POST', `/api/programs/${id}/skip`, body))).toEqual(VALIDATION);
    }
  });

  it('skips one week when a program of one planned workout is skipped twice', async () => {
    const { ana } = await setUp();
    const { id } = await create(ana, program([[squat()]], { weeks: 4 }));
    const { nextPlannedWorkoutId: a } = await act(ana, id, 'activate');

    expect(position(viewOf(await sendSkip(ana, id, a, 1)))).toBe('week 2, A');
    expect(answer(await sendSkip(ana, id, a, 1))).toEqual([409, { error: 'program_changed' }]);
    expect(answer(await sendSkip(ana, id, a, 3))).toEqual([409, { error: 'program_changed' }]);
    expect(position(await read(ana, id))).toBe('week 2, A');
  });

  it('goes back to week 1, A on a restart and keeps the current targets', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, abc(1));
    await act(ana, view.id, 'activate');
    const [target] = await targetIds(db, view);
    await setTarget(db, target, { values: reps(5, 5, 5, 70_000), missCount: 1 });
    for (let i = 0; i < 3; i++) await skip(ana, view.id);
    expect(answer(await ana('POST', `/api/programs/${view.id}/activate`))).toEqual([409, { error: 'program_finished' }]);

    const restarted = await act(ana, view.id, 'restart');

    expect(restarted.status).toBe('active');
    expect(position(restarted)).toBe('week 1, A');
    expect(restarted.plannedWorkouts[0].blocks[0]).toMatchObject({ values: { weightG: 70_000 }, missCount: 1 });
  });

  it('is kept while the program is inactive, when it cannot be skipped', async () => {
    const { ana } = await setUp();
    const { id, plannedWorkouts: days } = await create(ana, abc());
    const notActive = [409, { error: 'program_not_active' }];
    expect(answer(await sendSkip(ana, id, days[0].id))).toEqual(notActive);
    await act(ana, id, 'activate');
    await skip(ana, id);

    const inactive = await act(ana, id, 'deactivate');
    expect(inactive.status).toBe('inactive');
    expect(position(inactive)).toBe('week 1, B');
    expect(answer(await sendSkip(ana, id, days[1].id))).toEqual(notActive);

    const active = await act(ana, id, 'activate');
    expect(active.status).toBe('active');
    expect(position(active)).toBe('week 1, B');
  });

  it('is the first planned workout of the program as it is when first activated', async () => {
    const { ana } = await setUp();
    const view = await create(ana, abc());
    await save(ana, { ...view, plannedWorkouts: [...view.plannedWorkouts].reverse() });
    expect(position(await act(ana, view.id, 'activate'))).toBe('week 1, C');
  });

  it('raises the version with every change', async () => {
    const { ana } = await setUp();
    const { id } = await create(ana, abc());
    const versions = [
      (await act(ana, id, 'activate')).version,
      (await skip(ana, id)).version,
      (await act(ana, id, 'deactivate')).version,
      (await act(ana, id, 'restart')).version,
    ];
    expect(versions).toEqual([2, 3, 4, 5]);
  });

  it('allows several active programs', async () => {
    const { ana } = await setUp();
    const first = await create(ana, abc());
    const second = await create(ana, abc());
    await act(ana, first.id, 'activate');
    await act(ana, second.id, 'activate');
    const { programs: listed }: ProgramList = (await ana('GET', '/api/programs')).json();
    expect(listed.map(({ status }) => status)).toEqual(['active', 'active']);
  });

  /** An active A, B, C with this many planned workouts skipped. */
  async function standingAfter(ana: Caller, skips: number, weeks = 2): Promise<ProgramView> {
    const { id } = await create(ana, abc(weeks));
    let view = await act(ana, id, 'activate');
    for (let i = 0; i < skips; i++) view = await skip(ana, id);
    return view;
  }

  type Planned = ProgramInput['plannedWorkouts'][number];
  const added = (name: string): Planned => ({ name, blocks: [bench()] });

  it.each<[string, number, (a: Planned, b: Planned, c: Planned) => Planned[], string]>([
    ['B next, B deleted', 1, (a, _b, c) => [a, c], 'week 1, C'],
    ['C next, C deleted', 2, (a, b) => [a, b], 'week 2, A'],
    ['A next, A deleted', 0, (_a, b, c) => [b, c], 'week 1, B'],
    ['B next, A and B deleted', 1, (_a, _b, c) => [c], 'week 1, C'],
    ['B next, B replaced by D', 1, (a, _b, c) => [a, added('D'), c], 'week 1, D'],
    ['B next, B deleted and D added in front', 1, (a, _b, c) => [added('D'), a, c], 'week 1, C'],
    ['B next, B deleted and C moved before A', 1, (a, _b, c) => [c, a], 'week 1, C'],
    ['C next, C deleted, A and B swapped', 2, (a, b) => [b, a], 'week 2, B'],
    ['B next, A deleted', 1, (_a, b, c) => [b, c], 'week 1, B'],
    ['B next, B moved to the end', 1, (a, b, c) => [a, c, b], 'week 1, B'],
    ['A next, all replaced by D', 0, () => [added('D')], 'week 1, D'],
  ])('with %s', async (_name, skips, change, expected) => {
    const { ana } = await setUp();
    const view = await standingAfter(ana, skips);
    const [a, b, c] = view.plannedWorkouts;
    const saved = viewOf(
      await ana('PUT', `/api/programs/${view.id}`, { ...view, plannedWorkouts: change(a, b, c) }),
    );
    expect(saved.status).toBe('active');
    expect(position(saved)).toBe(expected);
  });

  it('is past the end when the last planned workout of the last week is next and deleted', async () => {
    const { ana } = await setUp();
    const view = await standingAfter(ana, 2, 1);
    const saved = await save(ana, { ...view, plannedWorkouts: view.plannedWorkouts.slice(0, 2) });
    expect(saved).toMatchObject({ status: 'finished', week: 1, nextPlannedWorkoutId: null });
  });

  it('is past the end when the weeks are lowered below the current one', async () => {
    const { ana } = await setUp();
    const view = await standingAfter(ana, 4);
    expect(await save(ana, { ...view, weeks: 1 })).toMatchObject({
      status: 'finished',
      weeks: 1,
      week: 1,
      nextPlannedWorkoutId: null,
    });
  });
});

describe('what finishing a workout uses', () => {
  const advance = (db: Db, id: string) => db.transaction((tx) => advanceProgram(tx, id));

  it('moves the program on, and stops when it is finished', async () => {
    const { db, ana } = await setUp();
    const { id } = await create(ana, abc(1));
    await act(ana, id, 'activate');
    await advance(db, id);
    expect(position(await read(ana, id))).toBe('week 1, B');
    await advance(db, id);
    await advance(db, id);
    const finished = await read(ana, id);
    expect(finished).toMatchObject({ status: 'finished', nextPlannedWorkoutId: null });
    await advance(db, id);
    expect(await read(ana, id)).toEqual(finished);
  });

  it('moves a program that was deactivated meanwhile without activating it', async () => {
    const { db, ana } = await setUp();
    const { id } = await create(ana, abc());
    await act(ana, id, 'activate');
    await act(ana, id, 'deactivate');
    await advance(db, id);
    const view = await read(ana, id);
    expect(view.status).toBe('inactive');
    expect(position(view)).toBe('week 1, B');
  });

  it('writes a target as the rules give it and raises the version of its program only', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, program([[squat()], [squat(), bench()]]));
    const other = await create(ana, abc());
    const [target] = await targetIds(db, view);
    const state: TargetState = {
      rule: 'weight_every_time',
      stepG: 2500,
      values: reps(5, 5, 5, 1_002_500),
      missCount: 1,
    };

    await db.transaction((tx) => writeTargetState(tx, target, state));

    const after = await read(ana, view.id);
    expect(after.version).toBe(view.version + 1);
    expect(after.plannedWorkouts[0].blocks[0]).toMatchObject(state);
    expect(after.plannedWorkouts[1].blocks).toMatchObject([state, { ...bench(), missCount: 0 }]);
    expect(await read(ana, other.id)).toEqual(other);
  });

  it('raises the version of one program and changes nothing else', async () => {
    const { db, ana } = await setUp();
    const view = await create(ana, abc());
    const other = await create(ana, abc());
    await db.transaction((tx) => raiseVersion(tx, view.id));
    expect(await read(ana, view.id)).toEqual({ ...view, version: view.version + 1 });
    expect(await read(ana, other.id)).toEqual(other);
  });

  it('fails when the target is gone', async () => {
    const { db } = await setUp();
    const state: TargetState = { rule: 'weight_every_time', stepG: 2500, values: reps(5, 5, 5), missCount: 0 };
    await expect(db.transaction((tx) => writeTargetState(tx, randomUUID(), state))).rejects.toThrow(/no target/);
  });
});

describe('request size', () => {
  it('has its own limit on programs', async () => {
    const { app, ana } = await setUp();
    expect(app.initialConfig.bodyLimit).toBe(64 * 1024);
    const response = await ana('POST', '/api/programs', { ...abc(), id: randomUUID(), padding: 'x'.repeat(256 * 1024) });
    expect(answer(response)).toEqual([413, { error: 'validation' }]);
  });
});
