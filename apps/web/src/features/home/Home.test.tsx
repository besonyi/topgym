import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { failure, fakeApi, lateAnswer, OFFLINE } from '../../test/fakeApi';
import { EXERCISES, person, plannedWorkout, program, workout } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const home = (more: Record<string, unknown> = {}) =>
  fakeApi({
    'GET /api/me': person(),
    'GET /api/programs': { programs: [program()] },
    'GET /api/workouts/current': null,
    'GET /api/exercises': { exercises: EXERCISES },
    ...more,
  });

const second = program({
  id: 'program-2',
  name: 'Rings',
  weeks: 6,
  week: 2,
  nextPlannedWorkoutId: 'rings-a',
  plannedWorkouts: [plannedWorkout('rings-a', 'Rings A')],
});

describe('Home', () => {
  it('shows the next planned workout with its week and targets', async () => {
    home();
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Push' })).toBeVisible();
    expect(screen.getByText('Winter strength')).toBeVisible();
    expect(screen.getByText('Week 3 of 8')).toBeVisible();
    const block = (await screen.findByText('Barbell Bench Press')).closest('li')!;
    expect(block).toHaveTextContent('3 × 8–12');
    expect(block).toHaveTextContent('62.5 kg');
    expect(screen.getByRole('button', { name: 'Start Push' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'One-off workout' })).toBeVisible();
  });

  it('lists every active program and starts the chosen one', async () => {
    const inactive = program({ id: 'program-3', name: 'Old plan', status: 'inactive' });
    const api = home({
      'GET /api/programs': { programs: [second, inactive, program()] },
      'POST /api/workouts': workout(),
    });
    const { user, path } = renderApp();
    expect(await screen.findByRole('button', { name: 'Start Rings A' })).toBeVisible();
    expect(screen.getByText('Week 2 of 6')).toBeVisible();
    expect(screen.getByText('Week 3 of 8')).toBeVisible();
    expect(screen.queryByText('Old plan')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Push/ }));
    await user.click(screen.getByRole('button', { name: 'Start Push' }));
    await waitFor(() => expect(path()).toBe('/workout'));
    expect(api.lastBody('POST /api/workouts')).toEqual({ programId: 'program-1' });
  });

  it('starts a one-off workout', async () => {
    const api = home({ 'POST /api/workouts': workout({ name: '', programId: null }) });
    const { user, path } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'One-off workout' }));
    await waitFor(() => expect(path()).toBe('/workout'));
    expect(api.lastBody('POST /api/workouts')).toEqual({});
  });

  it('continues the workout in progress instead of starting another', async () => {
    home({ 'GET /api/workouts/current': workout(), 'GET /api/programs': { programs: [program(), second] } });
    const { user, path } = renderApp();
    const button = await screen.findByRole('link', { name: 'Continue workout' });
    expect(screen.getByText(/^Started at /)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Next in your programs' })).toBeVisible();
    expect(screen.getByText('Week 2 of 6')).toBeVisible();
    // Its own program moves on only when it is finished.
    expect(screen.queryByText('Week 3 of 8')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Start/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'One-off workout' })).not.toBeInTheDocument();
    await user.click(button);
    expect(path()).toBe('/workout');
  });

  it('says nothing about programs when the only one is being done', async () => {
    home({ 'GET /api/workouts/current': workout() });
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Push' })).toBeVisible();
    expect(screen.queryByText('Next in your programs')).not.toBeInTheDocument();
    expect(screen.queryByText('Winter strength')).not.toBeInTheDocument();
  });

  it('shows that the exercises are still loading', async () => {
    const list = lateAnswer();
    home({ 'GET /api/exercises': list.route });
    renderApp();
    await screen.findByRole('heading', { name: 'Push' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await list.arrive({ exercises: EXERCISES });
    expect(await screen.findByText('Barbell Bench Press')).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('opens the existing workout when one was started on another phone', async () => {
    const api = home({
      'POST /api/workouts': () => {
        api.set({ 'GET /api/workouts/current': workout() });
        return failure(409, 'workout_in_progress', { workoutId: 'workout-1' });
      },
    });
    const { user, path, client } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Start Push' }));
    await waitFor(() => expect(path()).toBe('/workout'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // What the workout screen reads must not be the old "no workout".
    expect(client.getQueryData(['workouts', 'current'])).toMatchObject({ id: 'workout-1' });
  });

  it('starts only once however often the button is tapped', async () => {
    const api = home({ 'POST /api/workouts': () => new Promise(() => {}) });
    const { user } = renderApp();
    const button = await screen.findByRole('button', { name: 'Start Push' });
    await user.dblClick(button);
    expect(api.count('POST /api/workouts')).toBe(1);
  });

  it('reloads when the program is no longer active', async () => {
    const api = home({
      'POST /api/workouts': () => {
        api.set({ 'GET /api/programs': { programs: [] } });
        return failure(409, 'program_not_active');
      },
    });
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Start Push' }));
    expect(await screen.findByRole('heading', { name: 'No program yet' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('This program is not active.');
  });

  it('says that there is no connection, and tries again', async () => {
    const api = home({ 'GET /api/programs': OFFLINE });
    const { user } = renderApp();
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    api.set({ 'GET /api/programs': { programs: [program()] } });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Push' })).toBeVisible();
  });

  it('still starts a workout when the exercise names cannot be loaded', async () => {
    home({ 'GET /api/exercises': failure(500, 'internal') });
    renderApp();
    expect(await screen.findByRole('button', { name: 'Start Push' })).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('Home without an active program', () => {
  it('helps someone who has none', async () => {
    home({ 'GET /api/programs': { programs: [] } });
    const { user, path } = renderApp();
    expect(await screen.findByRole('heading', { name: 'No program yet' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'One-off workout' })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Create a program' }));
    expect(path()).toBe('/programs/new');
  });

  it('leads someone who has some to them', async () => {
    home({ 'GET /api/programs': { programs: [program({ status: 'finished', nextPlannedWorkoutId: null })] } });
    const { user, path } = renderApp();
    expect(await screen.findByRole('heading', { name: 'No active program' })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Choose a program' }));
    expect(path()).toBe('/programs');
  });
});

describe('skipping', () => {
  const openSheet = async (user: ReturnType<typeof renderApp>['user']) => {
    await user.click(await screen.findByRole('button', { name: 'Skip this workout' }));
    return screen.getByRole('dialog', { name: 'Skip Push?' });
  };

  it('asks first, and says what comes next', async () => {
    const api = home();
    const { user } = renderApp();
    const sheet = await openSheet(user);
    expect(sheet).toHaveTextContent('Pull');
    // A press that began in the sheet, such as selecting its text, does not close it.
    fireEvent.pointerDown(within(sheet).getByText(/Pull/));
    fireEvent.click(sheet);
    expect(sheet).toBeVisible();
    fireEvent.pointerDown(sheet);
    fireEvent.click(sheet);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await openSheet(user);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.calls.filter(({ route }) => route.startsWith('POST'))).toEqual([]);
  });

  it('sends the planned workout that was shown, and shows the next', async () => {
    const api = home({ 'POST /api/programs/program-1/skip': program({ nextPlannedWorkoutId: 'pull', version: 2 }) });
    const { user } = renderApp();
    const sheet = await openSheet(user);
    api.set({ 'GET /api/programs': { programs: [program({ nextPlannedWorkoutId: 'pull', version: 2 })] } });
    await user.click(within(sheet).getByRole('button', { name: 'Skip workout' }));
    expect(await screen.findByRole('heading', { name: 'Pull' })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.lastBody('POST /api/programs/program-1/skip')).toEqual({ plannedWorkoutId: 'push', week: 3 });
  });

  it('says that the program finishes with its last workout', async () => {
    home({ 'GET /api/programs': { programs: [program({ week: 8, nextPlannedWorkoutId: 'pull' })] } });
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Skip this workout' }));
    expect(screen.getByRole('dialog', { name: 'Skip Pull?' })).toHaveTextContent('finishes the program');
  });

  it.each(['program_changed', 'program_not_active', 'program_finished'] as const)(
    'shows the program as it is now on %s',
    async (code) => {
      const api = home({
        'POST /api/programs/program-1/skip': () => {
          api.set({ 'GET /api/programs': { programs: [program({ nextPlannedWorkoutId: 'pull', version: 2 })] } });
          return failure(409, code);
        },
      });
      const { user } = renderApp();
      const sheet = await openSheet(user);
      await user.click(within(sheet).getByRole('button', { name: 'Skip workout' }));
      expect(await screen.findByRole('heading', { name: 'Pull' })).toBeVisible();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toBeVisible();
    },
  );

  it('keeps the question open when there is no connection', async () => {
    home({ 'POST /api/programs/program-1/skip': OFFLINE });
    const { user } = renderApp();
    const sheet = await openSheet(user);
    await user.click(within(sheet).getByRole('button', { name: 'Skip workout' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('No connection');
  });
});
