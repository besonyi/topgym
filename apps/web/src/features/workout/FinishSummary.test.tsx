import { act, screen, waitFor } from '@testing-library/react';
import type { FinishSummary, WorkoutView } from '@topgym/shared';
import { failure, fakeApi, OFFLINE } from '../../test/fakeApi';
import { fakeWorkout } from '../../test/fakeWorkout';
import {
  doneSet,
  DUMBBELL_ROW,
  EXERCISES,
  finished,
  person,
  program,
  PULL_UP,
  reps,
  targetChange,
  workout,
  workoutBlock,
} from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const FINISH = 'POST /api/workouts/workout-1/finish';
const BENCH_60 = reps(3, 8, 12, 60_000);
const done = finished({
  blocks: [
    workoutBlock('barbell-bench-press', BENCH_60, {
      sets: [
        doneSet('warm', 8, 20_000, { warmUp: true }),
        ...[0, 1, 2].map((at) => doneSet(`bench-${at}`, 12, 60_000, { position: at + 1 })),
      ],
    }),
    workoutBlock('dumbbell-row', reps(3, 8, 12, 20_000), { sets: [doneSet('row', 5, 20_000)] }),
    workoutBlock('pull-up', null, { swapped: true, sets: [doneSet('pull', 9, null)] }),
  ],
});
const CHANGES = [
  targetChange('barbell-bench-press', BENCH_60, reps(3, 8, 12, 62_500)),
  targetChange('dumbbell-row', reps(3, 8, 12, 20_000), reps(3, 8, 12, 20_000), { outcome: 'miss', misses: 2 }),
];

function open(more: Record<string, unknown> = {}, given: WorkoutView = done) {
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/exercises': { exercises: [...EXERCISES, DUMBBELL_ROW, PULL_UP] },
    'GET /api/programs': { programs: [program()] },
    'GET /api/workouts/current': null,
    'GET /api/workouts/workout-1': given,
    [FINISH]: { workout: given, changes: CHANGES } satisfies FinishSummary,
    ...more,
  });
  return { api, ...renderApp('/history/workout-1') };
}
const figure = (name: string) => screen.getByText(name, { selector: 'dt' }).closest('div')!;

afterEach(() => {
  vi.useRealTimers();
});

describe('the summary of a finished workout', () => {
  it('says in words what changed, how many sets were done and how long it took', async () => {
    const { user, path } = open();
    expect(await screen.findByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();
    expect(screen.getByText('Dumbbell Row stayed at 20 kg, 2 misses')).toBeVisible();
    expect(screen.getByText('No change for Pull-Up.')).toBeVisible();
    // The warm-up counts for nothing, but was done.
    expect(figure('Sets')).toHaveTextContent('5');
    expect(figure('Warm-ups')).toHaveTextContent('1');
    expect(figure('Time')).toHaveTextContent('55 min');
    await user.click(screen.getByRole('link', { name: 'Done' }));
    await waitFor(() => expect(path()).toBe('/'));
  });

  it('is there right after finishing, without waiting for another answer', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const server = fakeWorkout(workout({ blocks: [workoutBlock('barbell-bench-press', reps(1, 8, 12, 60_000))] }));
    const api = fakeApi({
      'GET /api/me': person(),
      'GET /api/exercises': { exercises: EXERCISES },
      'GET /api/programs': { programs: [program()] },
      ...server.routes,
      [FINISH]: () => {
        const summary = { ...(server.routes[FINISH] as () => FinishSummary)(), changes: CHANGES.slice(0, 1) };
        // Only finishing itself is answered.
        api.set({ [FINISH]: OFFLINE });
        return summary;
      },
    });
    const { user, path } = renderApp('/workout');
    // A moment passes before each tap: one too soon could be a finger that landed twice.
    const tap = async (name: string) => {
      const button = await screen.findByRole('button', { name });
      vi.advanceTimersByTime(2000);
      await user.click(button);
    };
    await tap('Log set');
    api.set({ 'GET /api/workouts/workout-1': OFFLINE });
    await tap('Finish workout');
    // The path changes a moment before the screen does.
    expect(await screen.findByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();
    expect(path()).toBe('/history/workout-1');
  });

  it('stays when the connection is gone right after finishing', async () => {
    const { api, client } = open();
    expect(await screen.findByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();
    api.set({ 'GET /api/workouts/workout-1': OFFLINE, [FINISH]: OFFLINE });
    await act(async () => {
      await client.invalidateQueries();
      // The screen follows a moment later.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(client.getQueryState(['workouts', 'summary', 'workout-1'])?.status).toBe('error');
    expect(screen.getByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is never asked of a workout in progress, which would finish it', async () => {
    const { api } = open({}, workout({ blocks: done.blocks }));
    expect(await screen.findByText('This workout is still in progress.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Continue workout' })).toHaveAttribute('href', '/workout');
    expect(api.count(FINISH)).toBe(0);
  });

  it('can be asked for again, while the sets are there already', async () => {
    const { api, user } = open({ [FINISH]: OFFLINE });
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    expect(screen.getByRole('button', { name: 'Set 1: 20 kg × 5. Change' })).toBeVisible();
    api.set({ [FINISH]: { workout: done, changes: CHANGES } });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says nothing about targets after a one-off workout', async () => {
    const oneOff = { ...done, name: '', programId: null, blocks: [workoutBlock('pull-up', null, { sets: [doneSet('a', 9, null)] })] };
    open({ [FINISH]: { workout: oneOff, changes: [] } }, oneOff);
    expect(await screen.findByRole('heading', { level: 1, name: 'One-off workout' })).toBeVisible();
    expect(figure('Sets')).toHaveTextContent('1');
    expect(screen.queryByText('Warm-ups')).not.toBeInTheDocument();
    expect(screen.queryByText('Your targets')).not.toBeInTheDocument();
    expect(screen.queryByText(/No change/)).not.toBeInTheDocument();
  });

  it('does not exist for a workout of nobody, or of someone else', async () => {
    const { api } = open({ 'GET /api/workouts/workout-1': failure(404, 'not_found') });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(api.count(FINISH)).toBe(0);
  });
});
