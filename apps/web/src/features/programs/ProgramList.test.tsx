import { screen, waitFor, within } from '@testing-library/react';
import type { ProgramView } from '@topgym/shared';
import { failure, fakeApi, NO_CONTENT, OFFLINE } from '../../test/fakeApi';
import { EXERCISES, person, program } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const ACTIVE = program();
const PAUSED = program({ id: 'paused', name: 'Summer cut', status: 'inactive', week: 2 });
const NEW = program({ id: 'new-one', name: 'Bars', status: 'inactive', week: 1, nextPlannedWorkoutId: null });
const FINISHED = program({ id: 'finished', name: 'Autumn base', status: 'finished', week: 8, nextPlannedWorkoutId: null });

function open(programs: ProgramView[] = [ACTIVE, PAUSED, NEW, FINISHED], more: Record<string, unknown> = {}) {
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/programs': { programs },
    'GET /api/workouts/current': null,
    'GET /api/exercises': { exercises: EXERCISES },
    ...more,
  });
  return { api, ...renderApp('/programs') };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const openProgram = async (user: ReturnType<typeof renderApp>['user'], name: string) =>
  user.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));

describe('the programs', () => {
  it('are listed as active, not active and finished', async () => {
    open();
    const section = async (name: string) => within(await screen.findByRole('region', { name }));
    expect((await section('Active')).getByRole('button')).toHaveTextContent('Winter strengthWeek 3 of 8. Next: Push');
    const inactive = (await section('Not active')).getAllByRole('button');
    expect(inactive.map((row) => row.textContent)).toEqual([
      'Summer cutStopped in week 2 of 8',
      'Bars8 weeks, 2 workouts',
    ]);
    expect((await section('Finished')).getByRole('button')).toHaveTextContent('Autumn base');
  });

  it('say what a program is when there is none', async () => {
    open([]);
    expect(await screen.findByText(/A program lists your workouts for some weeks/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Create a program' })).toHaveAttribute('href', '/programs/new');
  });

  it('can be activated, more than one at a time, and deactivated', async () => {
    const { api, user } = open(undefined, {
      'POST /api/programs/paused/activate': () => {
        api.set({ 'GET /api/programs': { programs: [ACTIVE, { ...PAUSED, status: 'active' }] } });
        return { ...PAUSED, status: 'active' };
      },
      'POST /api/programs/program-1/deactivate': { ...ACTIVE, status: 'inactive' },
    });
    await openProgram(user, 'Summer cut');
    await user.click(button('Activate'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const active = within(screen.getByRole('region', { name: 'Active' }));
    expect(active.getAllByRole('button')).toHaveLength(2);
    await openProgram(user, 'Winter strength');
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
    await user.click(button('Deactivate'));
    await waitFor(() => expect(api.count('POST /api/programs/program-1/deactivate')).toBe(1));
  });

  it('ask before a restart, and say what stays', async () => {
    const { api, user } = open(undefined, { 'POST /api/programs/finished/restart': { ...FINISHED, status: 'active', week: 1 } });
    await openProgram(user, 'Autumn base');
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
    await user.click(button('Restart'));
    expect(api.count('POST /api/programs/finished/restart')).toBe(0);
    expect(screen.getByRole('dialog')).toHaveTextContent('your past workouts remain');
    await user.click(button('Restart program'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.count('POST /api/programs/finished/restart')).toBe(1);
  });

  it('ask before deleting, and say what stays', async () => {
    const { api, user } = open(undefined, { 'DELETE /api/programs/paused': OFFLINE });
    await openProgram(user, 'Summer cut');
    await user.click(button('Delete'));
    expect(api.count('DELETE /api/programs/paused')).toBe(0);
    expect(screen.getByRole('dialog')).toHaveTextContent('Your past workouts remain.');
    await user.click(button('Delete program'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    // It was deleted all the same; only the answer was lost.
    api.set({
      'DELETE /api/programs/paused': failure(404, 'not_found'),
      'GET /api/programs': { programs: [ACTIVE] },
    });
    await user.click(button('Delete program'));
    await waitFor(() => expect(screen.queryByText('Summer cut')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    api.set({ 'DELETE /api/programs/program-1': NO_CONTENT, 'GET /api/programs': { programs: [] } });
    await openProgram(user, 'Winter strength');
    await user.click(button('Delete'));
    await user.click(button('Delete program'));
    expect(await screen.findByText(/A program lists your workouts for some weeks/)).toBeVisible();
  });

  it('offer no restart for one that was never started', async () => {
    const { user } = open();
    await openProgram(user, 'Bars');
    expect(screen.queryByRole('button', { name: 'Restart' })).not.toBeInTheDocument();
  });
});
