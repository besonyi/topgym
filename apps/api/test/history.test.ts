import type { ExerciseHistory, ListedWorkout, SetInput, WorkoutList, WorkoutView } from '@topgym/shared';
import { answer, squat, VALIDATION } from './builders';
import { signIn, type Caller } from './helpers';
import { add, finish, logAll, NOT_FOUND, ok, setUp, start, startWith, times } from './training';

type Setup = Awaited<ReturnType<typeof setUp>>;

/** Finishes a one-off with these sets of these exercises, a minute after the one before. */
async function past({ clock }: Setup, call: Caller, ...done: Array<[string, Array<Partial<SetInput>>]>) {
  const { id } = await start(call);
  for (const [index, [exerciseId, sets]] of done.entries()) {
    await logAll(call, ok<WorkoutView>(await add(call, id, exerciseId, index)), index, sets);
  }
  clock.advance(60);
  return (await finish(call, id)).workout;
}

const list = async (call: Caller, before?: string) =>
  ok<WorkoutList>(await call('GET', `/api/workouts${before ? `?before=${before}` : ''}`)).workouts;
/** A workout as the list has it. */
const listed = ({ blocks, ...workout }: WorkoutView): ListedWorkout => ({
  ...workout,
  blocks: blocks.map(({ lastSets: _lastSets, ...block }) => block),
});
const history = async (call: Caller, exerciseId = 'barbell-squat') =>
  ok<ExerciseHistory>(await call('GET', `/api/exercises/${exerciseId}/history`)).entries;

describe('the list of workouts', () => {
  it('has the finished ones with their sets, newest first', async () => {
    const all = await setUp();
    const { ana } = all;
    expect(await list(ana)).toEqual([]);
    const first = await past(all, ana, ['barbell-squat', times(2)]);
    const second = await past(all, ana, ['push-up', [{ weightG: null }]], ['barbell-squat', times(1)]);
    await startWith(ana, squat());
    expect(await list(ana)).toEqual([second, first].map(listed));
    expect(second.blocks.map((block) => block.exerciseId)).toEqual(['push-up', 'barbell-squat']);
  });

  it('comes in pages of 20', async () => {
    const all = await setUp();
    const { ana } = all;
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.unshift((await past(all, ana, ['barbell-squat', times(2)])).id);
    const page = await list(ana);
    expect(page.map((workout) => workout.id)).toEqual(ids.slice(0, 20));
    const rest = await list(ana, page.at(-1)!.finishedAt!);
    expect(rest.map((workout) => workout.id)).toEqual(ids.slice(20));
    expect(await list(ana, rest[0].finishedAt!)).toEqual([]);
  });

  it.each(['', 'yesterday', '2026-12-23', '2026-02-30T10:00:00Z', '0000-01-01T00:00:00Z', '1', 'x&before=y'])(
    'refuses to start before "%s"',
    async (before) => {
      const { ana } = await setUp();
      expect(answer(await ana('GET', `/api/workouts?before=${before}`))).toEqual(VALIDATION);
    },
  );

  it('has only those of the person who asks', async () => {
    const all = await setUp();
    const bob = await signIn(all.app, 'bob');
    const hers = await past(all, all.ana, ['barbell-squat', times(1)]);
    expect(await list(bob)).toEqual([]);
    const his = await past(all, bob, ['barbell-squat', times(1)]);
    expect(await list(bob)).toEqual([listed(his)]);
    expect(await list(all.ana)).toEqual([listed(hers)]);
    expect((await all.app.inject({ url: '/api/workouts' })).statusCode).toBe(401);
  });
});

describe('one workout', () => {
  it('can be read in progress and finished', async () => {
    const all = await setUp();
    const { workout } = await startWith(all.ana, squat());
    const url = `/api/workouts/${workout.id}`;
    expect(ok(await all.ana('GET', url))).toEqual(workout);
    await logAll(all.ana, workout, 0, times(5));
    const { workout: finished } = await finish(all.ana, workout.id);
    expect(ok(await all.ana('GET', url))).toEqual(finished);
    expect(finished.blocks[0].sets).toHaveLength(5);
  });

  it('shows what was done the time before it', async () => {
    const all = await setUp();
    const { ana } = all;
    const first = await past(all, ana, ['barbell-squat', [{ reps: 1 }]]);
    const second = await past(all, ana, ['barbell-squat', [{ reps: 2 }]]);
    const third = await past(all, ana, ['barbell-squat', [{ reps: 3 }]]);
    const lastReps = (workout: WorkoutView) => workout.blocks[0].lastSets.map((set) => set.reps);
    expect([first, second, third].map(lastReps)).toEqual([[], [1], [2]]);
    // Also once there are later ones.
    for (const workout of [first, second, third]) {
      expect(ok(await ana('GET', `/api/workouts/${workout.id}`))).toEqual(workout);
    }
  });

  it('is 404 for another person and for an id that could not be one', async () => {
    const all = await setUp();
    const bob = await signIn(all.app, 'bob');
    const { id } = await past(all, all.ana, ['barbell-squat', times(1)]);
    expect(answer(await bob('GET', `/api/workouts/${id}`))).toEqual(NOT_FOUND);
    expect(answer(await bob('POST', `/api/workouts/${id}/finish`))).toEqual(NOT_FOUND);
    expect(answer(await bob('GET', '/api/workouts/1'))).toEqual(NOT_FOUND);
  });
});

describe('the history of an exercise', () => {
  it('has its working sets per finished workout, newest first', async () => {
    const all = await setUp();
    const { ana } = all;
    const first = await past(all, ana, ['barbell-squat', [{ warmUp: true, reps: 9 }, { reps: 5 }, { reps: 4 }]]);
    await past(all, ana, ['barbell-squat', times(2, { warmUp: true })]);
    await past(all, ana, ['push-up', [{ weightG: null }]]);
    // Two blocks of it, one after the other.
    const last = await past(all, ana, ['barbell-squat', [{ reps: 3 }, { reps: 2 }]], ['barbell-squat', [{ reps: 1 }]]);
    const { workout } = await startWith(ana, squat());
    await logAll(ana, workout, 0, times(1));

    const [a, b] = last.blocks;
    expect(await history(ana)).toEqual([
      { workoutId: last.id, finishedAt: last.finishedAt, sets: [...a.sets, ...b.sets] },
      { workoutId: first.id, finishedAt: first.finishedAt, sets: first.blocks[0].sets.slice(1) },
    ]);
    expect([...a.sets, ...b.sets].map((set) => set.reps)).toEqual([3, 2, 1]);
  });

  it('has the exercise that was done, not the one swapped out', async () => {
    const { ana } = await setUp();
    const { workout } = await startWith(ana, squat());
    const url = `/api/workouts/${workout.id}/blocks/${workout.blocks[0].id}/swap`;
    const swapped = ok<WorkoutView>(await ana('POST', url, { exerciseId: 'barbell-bench-press', permanent: false }));
    await logAll(ana, swapped, 0, times(1));
    await finish(ana, workout.id);
    expect(await history(ana)).toEqual([]);
    expect(await history(ana, 'barbell-bench-press')).toMatchObject([{ workoutId: workout.id, sets: [{ reps: 5 }] }]);
  });

  it('has only what the person who asks did', async () => {
    const all = await setUp();
    const bob = await signIn(all.app, 'bob');
    await past(all, all.ana, ['barbell-squat', times(1)]);
    expect(await history(bob)).toEqual([]);
    expect((await all.app.inject({ url: '/api/exercises/barbell-squat/history' })).statusCode).toBe(401);
  });

  it.each(['no-such-exercise', 'NOT_ONE', '%00'])('is 404 for the unknown %s', async (id) => {
    const { ana } = await setUp();
    expect(answer(await ana('GET', `/api/exercises/${id}/history`))).toEqual(NOT_FOUND);
  });
});
