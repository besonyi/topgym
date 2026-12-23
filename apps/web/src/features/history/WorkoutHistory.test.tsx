import { screen, waitFor, within } from '@testing-library/react';
import { fakeApi, OFFLINE } from '../../test/fakeApi';
import { doneSet, EXERCISES, finished, finishedList, person, program, workoutBlock } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const FIRST = 'GET /api/workouts';
const after = (finishedAt: string) => `${FIRST}?before=${encodeURIComponent(finishedAt)}`;

function open(workouts: unknown[], more: Record<string, unknown> = {}, path = '/history') {
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/exercises': { exercises: EXERCISES },
    'GET /api/programs': { programs: [program()] },
    'GET /api/workouts/current': null,
    [FIRST]: { workouts },
    ...more,
  });
  return { api, ...renderApp(path) };
}
const rows = () => within(screen.getByRole('main')).getAllByRole('listitem').map((row) => row.textContent);

describe('past workouts', () => {
  it('are reached from Home, and each leads to its own screen', async () => {
    const sets = [doneSet('warm', 8, 20_000, { warmUp: true }), doneSet('a', 8, 60_000), doneSet('b', 8, 60_000)];
    const { user, path } = open(
      [
        finished({ blocks: [workoutBlock('barbell-bench-press', null, { sets })] }),
        finished({ id: 'workout-0', name: '', programId: null, finishedAt: '2026-12-19T18:00:00.000Z' }),
      ],
      {},
      '/',
    );
    await user.click(await screen.findByRole('link', { name: 'Past workouts' }));
    expect(path()).toBe('/history');
    expect(await screen.findByRole('link', { name: /^Push/ })).toHaveAttribute('href', '/history/workout-1');
    expect(rows()[0]).toMatch(/^Push.*21.* · 2 sets$/);
    expect(rows()[1]).toMatch(/^One-off workout.*19.* · No sets$/);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('are loaded 20 at a time, and stay when the next ones cannot be', async () => {
    const first = finishedList(20);
    const next = after(first[19].finishedAt!);
    const { api, user } = open(first, { [next]: OFFLINE });
    await user.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    expect(rows()).toHaveLength(20);
    api.set({ [next]: { workouts: finishedList(3, 20) } });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(rows()).toHaveLength(23));
    expect(rows()[22]).toMatch(/^Push 22/);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('end quietly when the last page was full', async () => {
    const first = finishedList(20);
    const { user } = open(first, { [after(first[19].finishedAt!)]: { workouts: [] } });
    await user.click(await screen.findByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument());
    expect(rows()).toHaveLength(20);
  });

  it('help in a sentence when there are none', async () => {
    open([]);
    expect(await screen.findByText('Every workout you finish shows up here, with its sets.')).toBeVisible();
  });

  it('can be asked for again without a connection', async () => {
    const { api, user } = open([], { [FIRST]: OFFLINE });
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    api.set({ [FIRST]: { workouts: finishedList(1) } });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /^Push 0/ })).toBeVisible();
  });
});
