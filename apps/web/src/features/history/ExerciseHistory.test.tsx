import { screen, waitFor, within } from '@testing-library/react';
import type { ExerciseHistoryEntry, ExerciseSummary, SetView } from '@topgym/shared';
import { fakeApi, OFFLINE } from '../../test/fakeApi';
import { ASSISTED_DIP, doneSet, exercise, person } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const BENCH = exercise('bench', 'Bench Press', {
  primaryMuscles: ['Chest'],
  secondaryMuscles: ['Triceps', 'Shoulders'],
  equipment: ['Barbell', 'Bench'],
});
/** One a day, newest first. */
const entries = (sets: SetView[][]): ExerciseHistoryEntry[] =>
  sets.map((all, at) => ({
    workoutId: `w-${at}`,
    finishedAt: new Date(Date.UTC(2026, 11, 20 - at, 12)).toISOString(),
    sets: all,
  }));
const HISTORY = 'GET /api/exercises/bench/history';

function open(sets: SetView[][], shown: ExerciseSummary = BENCH, more: Record<string, unknown> = {}) {
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/exercises': { exercises: [shown] },
    [`GET /api/exercises/${shown.id}/history`]: { entries: entries(sets) },
    ...more,
  });
  return { api, ...renderApp(`/exercises/${shown.id}`) };
}
const chart = () => screen.queryByRole('img');

describe('the screen of an exercise', () => {
  it('says what it is, and helps when there is no history', async () => {
    open([]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Bench Press' })).toBeVisible();
    expect(screen.getByText('Chest')).toBeVisible();
    expect(screen.getByText('Triceps, Shoulders')).toBeVisible();
    expect(screen.getByText('Barbell, Bench')).toBeVisible();
    expect(await screen.findByText(/^Nothing yet\./)).toBeVisible();
    expect(chart()).not.toBeInTheDocument();
  });

  it('shows the value of a single workout without a line', async () => {
    open([[doneSet('a', 8, 60_000), doneSet('b', 5, 65_000)]]);
    expect(await screen.findByText('Heaviest set per workout')).toBeVisible();
    expect(screen.getByText('65 kg')).toBeVisible();
    expect(chart()).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /60 kg × 8, 65 kg × 5/ })).toHaveAttribute('href', '/history/w-0');
  });

  it('draws a line for more, and says its first, best and last value in words', async () => {
    open([[doneSet('c', 5, 65_000)], [doneSet('b', 5, 70_000)], [doneSet('a', 5, 60_000)]]);
    expect(await screen.findByRole('img')).toHaveAccessibleName(
      /^Heaviest set per workout\. First, .*18.*: 60 kg\. Best: 70 kg\. Last, .*20.*: 65 kg\.$/,
    );
    expect(chart()!.querySelectorAll('line[data-part]')).toHaveLength(2);
    expect(chart()!.querySelectorAll('circle')).toHaveLength(1);
  });

  it('says for an assisted machine that lower is better', async () => {
    open([[doneSet('b', 8, 30_000)], [doneSet('a', 8, 20_000)], [doneSet('c', 8, 40_000)]], ASSISTED_DIP);
    expect(await screen.findByText('Least help per workout')).toBeVisible();
    expect(screen.getByText(/^Lower is better/)).toBeVisible();
    expect(chart()).toHaveAccessibleName(/First, .*: 40 kg\. Best: 20 kg\. Last, .*: 30 kg\.$/);
  });

  it('shows a very long history in steps, and all of it in the line', async () => {
    const { user } = open(Array.from({ length: 45 }, (_, at) => [doneSet(`s-${at}`, 5, 100_000 - at * 500)]));
    const list = within(await screen.findByRole('list', { name: 'History' }));
    expect(list.getAllByRole('link')).toHaveLength(20);
    expect(chart()!.querySelectorAll('line[data-part]')).toHaveLength(44);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(list.getAllByRole('link')).toHaveLength(45);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('does not exist for an exercise that is not in the list', async () => {
    fakeApi({ 'GET /api/me': person(), 'GET /api/exercises': { exercises: [BENCH] } });
    renderApp('/exercises/nothing');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
  });

  it('can be asked for again without a connection', async () => {
    const { api, user } = open([], BENCH, { [HISTORY]: OFFLINE });
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    expect(screen.getByText('Barbell, Bench')).toBeVisible();
    api.set({ [HISTORY]: { entries: entries([[doneSet('a', 8, 60_000)]]) } });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('60 kg')).toBeVisible());
  });
});
