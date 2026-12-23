import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { FinishSummary, SetInput, WorkoutView } from '@topgym/shared';
import { fakeApi, lateAnswer, OFFLINE } from '../../test/fakeApi';
import { fakeWorkout } from '../../test/fakeWorkout';
import {
  doneSet,
  EXERCISES,
  finished,
  person,
  plannedBlock,
  plannedWorkout,
  program,
  PULL_UP,
  reps,
  targetChange,
  workoutBlock,
} from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const FINISH = 'POST /api/workouts/workout-1/finish';
const PUT = 'PUT /api/workouts/workout-1/sets/*';
const DELETE = 'DELETE /api/workouts/workout-1/sets/*';
const BEFORE = reps(3, 8, 12, 60_000);
const RAISED = reps(3, 8, 12, 62_500);
const bench = workoutBlock('barbell-bench-press', BEFORE, {
  sets: [
    doneSet('warm', 8, 20_000, { warmUp: true }),
    ...[12, 12, 11].map((count, at) => doneSet(`bench-${at + 1}`, count, 60_000, { position: at + 1 })),
  ],
});
const swapped = workoutBlock('pull-up', null, { swapped: true, sets: [doneSet('pull-1', 9, null)] });
const skipped = workoutBlock('plank', { kind: 'hold', sets: 2, seconds: 45, weightG: null });

/** The API's side: the target of the bench press goes up once all three sets have 12 reps. */
function open({ blocks = [bench, swapped, skipped], ...more }: Partial<WorkoutView> = {}, routes: Record<string, unknown> = {}) {
  const server = fakeWorkout(finished({ blocks, ...more }));
  const isHit = () => server.now.blocks[0].sets.filter(({ reps, warmUp }) => !warmUp && reps === 12).length >= 3;
  const summary = (): FinishSummary => ({
    workout: server.now,
    changes: [
      isHit()
        ? targetChange('barbell-bench-press', BEFORE, RAISED)
        : targetChange('barbell-bench-press', BEFORE, BEFORE, { outcome: 'hold' }),
    ],
  });
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/exercises': { exercises: [...EXERCISES, PULL_UP] },
    ...server.routes,
    'GET /api/workouts/current': null,
    'GET /api/workouts': () => ({ workouts: [server.now] }),
    'GET /api/exercises/barbell-bench-press/history': () => ({
      entries: [{ workoutId: 'workout-1', finishedAt: server.now.finishedAt, sets: server.now.blocks[0].sets.slice(1) }],
    }),
    'GET /api/programs': () => ({
      programs: [
        program({
          plannedWorkouts: [
            plannedWorkout('push', 'Push', [plannedBlock('barbell-bench-press', isHit() ? RAISED : BEFORE)]),
          ],
        }),
      ],
    }),
    [FINISH]: summary,
    ...routes,
  });
  return { api, server, summary, ...renderApp('/history/workout-1') };
}
type Opened = ReturnType<typeof open>;

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const sheet = () => screen.getByRole('dialog');
/** Escape, or the back gesture of a phone. */
const dismiss = () => fireEvent(sheet(), new Event('cancel', { cancelable: true }));
const noSheet = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const puts = ({ api }: Opened) =>
  api.calls
    .filter(({ route }) => route.startsWith('PUT '))
    .map(({ route, body }) => ({ id: route.split('/').at(-1), ...(body as SetInput) }));
/** Time for what was answered to be on screen. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
/** Asks again for what is loaded, as coming back to the app does. */
async function reload(client: QueryClient, queryKey: string[], { isAnswered = true } = {}) {
  await act(async () => {
    const answers = client.invalidateQueries({ queryKey });
    if (isAnswered) await answers;
  });
  await settle();
}
async function correct({ user }: Opened, name: string, field: string, text: string) {
  await user.click(await screen.findByRole('button', { name }));
  await user.clear(screen.getByLabelText(field));
  await user.type(screen.getByLabelText(field), text);
  await user.click(button('Save set'));
}

describe('a past workout', () => {
  it('shows each exercise as it was done, warm-ups marked', async () => {
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Push' })).toBeVisible();
    expect(screen.getByText(/^Mon.*21.*–/)).toBeVisible();
    const sets = within(screen.getByRole('list', { name: 'Barbell Bench Press' }));
    expect(sets.getAllByRole('button').map((one) => one.getAttribute('aria-label') ?? one.textContent)).toEqual([
      'Warm-up: 20 kg × 8. Change',
      'Set 1: 60 kg × 12. Change',
      'Set 2: 60 kg × 12. Change',
      'Set 3: 60 kg × 11. Change',
      'Add a set to Barbell Bench Press',
    ]);
    expect(within(screen.getByRole('list', { name: 'Pull-Up' })).getByRole('button', { name: /^Set 1: 9 reps/ })).toBeVisible();
    const plank = screen.getByRole('heading', { name: 'Plank' }).closest('section')!;
    expect(plank).toHaveTextContent('No sets');
    // The exercises stay as they were.
    expect(screen.queryByRole('button', { name: /Swap|Move|Remove/ })).not.toBeInTheDocument();
  });

  it('says so when it does not know an exercise yet', async () => {
    open({ blocks: [bench, workoutBlock('brand-new', null, { sets: [doneSet('new-1', 9, null)] })] });
    expect(await screen.findByRole('heading', { name: 'Unknown exercise' })).toBeVisible();
  });

  it('refreshes the history and the targets when a set is corrected', async () => {
    const opened = open();
    const { user, path } = opened;
    expect(await screen.findByText(/^No change for Barbell Bench Press, /)).toBeVisible();

    // Every screen that shows it has been seen before, so that each has something old to show.
    await user.click(screen.getByRole('link', { name: 'Home' }));
    expect(await screen.findByText('60 kg')).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Exercises' }));
    await user.click(await screen.findByRole('link', { name: /Barbell Bench Press/ }));
    await user.click(await screen.findByRole('link', { name: /60 kg × 11/ }));
    await waitFor(() => expect(path()).toBe('/history/workout-1'));

    await correct(opened, 'Set 3: 60 kg × 11. Change', 'Reps', '12');
    await noSheet();
    expect(puts(opened)).toEqual([
      {
        id: 'bench-3',
        blockId: 'today-barbell-bench-press',
        exerciseId: 'barbell-bench-press',
        position: 3,
        reps: 12,
        seconds: null,
        weightG: 60_000,
        warmUp: false,
      },
    ]);
    expect(button('Set 3: 60 kg × 12. Change')).toBeVisible();
    expect(await screen.findByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();

    // Back to where it was opened from.
    await user.click(screen.getByRole('link', { name: 'Back' }));
    expect(path()).toBe('/exercises/barbell-bench-press');
    expect(await screen.findByText('60 kg × 12, 60 kg × 12, 60 kg × 12')).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Home' }));
    expect(await screen.findByText('62.5 kg')).toBeVisible();
  });

  it('does not show what a workout did before a correction, when it cannot ask again', async () => {
    const opened = open();
    await opened.user.click(await screen.findByRole('button', { name: 'Set 3: 60 kg × 11. Change' }));
    opened.api.set({ [FINISH]: OFFLINE });
    await opened.user.click(button('More: Reps'));
    await opened.user.click(button('Save set'));
    await noSheet();
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    expect(screen.queryByText(/^No change for/)).not.toBeInTheDocument();
    opened.api.set({ [FINISH]: opened.summary });
    await opened.user.click(button('Try again'));
    expect(await screen.findByText('Barbell Bench Press went up to 62.5 kg')).toBeVisible();
  });

  it('keeps what a workout did when only loading it again fails, without a correction', async () => {
    const { api, client } = open();
    expect(await screen.findByText(/^No change for/)).toBeVisible();
    api.set({ [FINISH]: OFFLINE });
    // The workout itself is newer than its summary then.
    await reload(client, ['workouts']);
    expect(client.getQueryState(['workouts', 'summary', 'workout-1'])?.status).toBe('error');
    expect(screen.getByText(/^No change for/)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the sets while the summary is still loading, and only its place waits', async () => {
    const late = lateAnswer();
    const { summary } = open({}, { [FINISH]: late.route });
    const set = await screen.findByRole('button', { name: 'Set 3: 60 kg × 11. Change' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await late.arrive(summary());
    expect(await screen.findByText(/^No change for/)).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(set).toBeInTheDocument();
  });

  it('changes nothing in an open sheet when the summary is loaded again', async () => {
    const late = lateAnswer();
    const { api, client, summary, user } = open({}, { [FINISH]: OFFLINE });
    await screen.findByRole('alert');
    await user.click(button('Set 3: 60 kg × 11. Change'));
    await user.click(button('More: Reps'));
    const opened = sheet();
    api.set({ [FINISH]: late.route });
    await reload(client, ['workouts', 'summary'], { isAnswered: false });
    expect(sheet()).toBe(opened);
    expect(screen.getByLabelText('Reps')).toHaveValue('12');
    await late.arrive(summary());
    expect(await screen.findByText(/^No change for/)).toBeInTheDocument();
    expect(sheet()).toBe(opened);
    expect(screen.getByLabelText('Reps')).toHaveValue('12');
  });

  it('keeps the sheet, its values and the id of an added set when neither it nor the summary gets through', async () => {
    const opened = open({}, { [PUT]: OFFLINE, [FINISH]: OFFLINE });
    const { api, server, user } = opened;
    await screen.findByRole('alert');
    await user.click(button('Add a set to Barbell Bench Press'));
    await user.click(button('More: Reps'));
    const values = () => ['Weight, kg', 'Reps'].map((name) => screen.getByLabelText<HTMLInputElement>(name).value);
    const [before, element, asked] = [values(), sheet(), api.count(FINISH)];
    await user.click(button('Save set'));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent('This set may not be saved yet.');
    await waitFor(() => expect(api.count(FINISH)).toBeGreaterThan(asked + 1));
    await settle();
    expect(sheet()).toBe(element);
    expect(values()).toEqual(before);
    api.set({ [PUT]: server.routes[PUT] });
    await user.click(button('Save set'));
    await noSheet();
    expect(puts(opened)).toHaveLength(2);
    expect(puts(opened)[1]).toEqual(puts(opened)[0]);
  });

  it('has an added set once when it was stored, its answer was lost and it is saved again', async () => {
    const opened = open({}, { [FINISH]: OFFLINE });
    const { api, server, user } = opened;
    api.set({
      [PUT]: (body: unknown, route: string) => {
        server.routes[PUT](body, route);
        return OFFLINE;
      },
    });
    await screen.findByRole('alert');
    await user.click(button('Add a set to Barbell Bench Press'));
    await user.click(button('Save set'));
    await within(sheet()).findByRole('alert');
    // It shows up behind the sheet, which stays.
    expect(await screen.findByRole('button', { name: /^Set 4: / })).toBeInTheDocument();
    await settle();
    api.set({ [PUT]: server.routes[PUT] });
    await user.click(button('Save set'));
    await noSheet();
    expect(new Set(puts(opened).map(({ id }) => id)).size).toBe(1);
    expect(server.now.blocks[0].sets).toHaveLength(5);
    expect(button(/^Set 4: /)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Set 5: / })).not.toBeInTheDocument();
  });

  it('does not say what a workout did before a correction whose answer was lost', async () => {
    const { api, server, user } = open();
    expect(await screen.findByText(/^No change for/)).toBeVisible();
    api.set({
      [FINISH]: OFFLINE,
      [PUT]: (body: unknown, route: string) => {
        server.routes[PUT](body, route);
        return OFFLINE;
      },
    });
    await user.click(button('Set 3: 60 kg × 11. Change'));
    await user.click(button('More: Reps'));
    await user.click(button('Save set'));
    await within(sheet()).findByRole('alert');
    dismiss();
    await noSheet();
    expect(await screen.findByRole('button', { name: 'Set 3: 60 kg × 12. Change' })).toBeVisible();
    await waitFor(() => expect(screen.queryByText(/^No change for/)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('cannot be edited while it is being saved', async () => {
    const late = lateAnswer();
    const { user } = open({}, { [PUT]: late.route });
    await user.click(await screen.findByRole('button', { name: 'Set 3: 60 kg × 11. Change' }));
    const fields = () => [screen.getByLabelText('Weight, kg'), screen.getByLabelText('Reps'), button('Warm-up')];
    for (const field of fields()) expect(field.closest('[inert]')).toBeNull();
    await user.click(button('Save set'));
    for (const field of fields()) expect(field.closest('[inert]')).not.toBeNull();
    await late.arrive(OFFLINE);
    await within(sheet()).findByRole('alert');
    for (const field of fields()) expect(field.closest('[inert]')).toBeNull();
  });

  it('says before saving when the next target can change, and not where there is none', async () => {
    const { user } = open();
    const note = 'If this is the latest result for its target, your next target can change, too.';
    await user.click(await screen.findByRole('button', { name: /^Set 1: 60 kg/ }));
    expect(within(sheet()).getByText(note)).toBeVisible();
    dismiss();
    await noSheet();
    await user.click(button(/^Set 1: 9 reps/));
    expect(within(sheet()).queryByText(note)).not.toBeInTheDocument();
  });

  it('adds a set, and a retry after a lost answer cannot add it twice', async () => {
    const opened = open({}, { [PUT]: OFFLINE });
    const { api, server, user } = opened;
    await user.click(await screen.findByRole('button', { name: 'Add a set to Barbell Bench Press' }));
    expect(within(sheet()).getByRole('heading', { name: 'Barbell Bench Press: Set 4' })).toBeVisible();
    expect(within(sheet()).queryByRole('button', { name: 'Delete this set' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Weight, kg')).toHaveValue('60');
    await user.clear(screen.getByLabelText('Weight, kg'));
    await user.type(screen.getByLabelText('Weight, kg'), '57,5');
    await user.click(button('Save set'));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent('No connection. This set may not be saved yet.');
    expect(screen.getByLabelText('Weight, kg')).toHaveValue('57,5');

    // Closed and opened again: still the same set, as long as it is not there.
    dismiss();
    await noSheet();
    await user.click(button('Add a set to Barbell Bench Press'));
    api.set({ [PUT]: server.routes[PUT] });
    await user.click(button('Save set'));
    await noSheet();
    const ids = puts(opened).map(({ id }) => id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
    expect(puts(opened)[1]).toMatchObject({ position: 4, warmUp: false });
    expect(button(/^Set 4: /)).toBeVisible();

    await user.click(button('Add a set to Barbell Bench Press'));
    await user.click(button('Save set'));
    await noSheet();
    expect(new Set(puts(opened).map(({ id }) => id)).size).toBe(2);
    expect(button(/^Set 5: /)).toBeVisible();
  });

  it('gives an added set another id when the first one was saved after all', async () => {
    const opened = open();
    const { api, server, user } = opened;
    api.set({
      [PUT]: (body: unknown, route: string) => {
        server.routes[PUT](body, route);
        return OFFLINE;
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Add a set to Pull-Up' }));
    await user.click(button('Save set'));
    await within(sheet()).findByRole('alert');
    dismiss();
    const pullUps = within(screen.getByRole('list', { name: 'Pull-Up' }));
    expect(await pullUps.findByRole('button', { name: /^Set 2: / })).toBeVisible();
    await user.click(button('Add a set to Pull-Up'));
    await user.click(button('Save set'));
    await within(sheet()).findByRole('alert');
    expect(new Set(puts(opened).map(({ id }) => id)).size).toBe(2);
  });

  it('deletes a set, also the last one, and keeps the sheet open until that is done', async () => {
    const late = lateAnswer();
    const { api, server, user } = open({}, { [DELETE]: OFFLINE });
    await user.click(await screen.findByRole('button', { name: /^Set 1: 9 reps/ }));
    await user.click(button('Delete this set'));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent('This set may not be deleted yet.');
    api.set({ [DELETE]: late.route });
    await user.click(button('Delete this set'));
    dismiss();
    await user.click(button('Save set'));
    expect(sheet()).toBeVisible();
    await late.arrive(server.routes[DELETE](undefined, 'DELETE /api/workouts/workout-1/sets/pull-1'));
    await noSheet();
    expect(api.calls.filter(({ route }) => route.startsWith('PUT'))).toEqual([]);
    expect(screen.getByRole('heading', { name: 'Pull-Up' }).closest('section')).toHaveTextContent('No sets');
  });

  it('says what is wrong with a number before it is sent', async () => {
    const opened = open();
    await correct(opened, 'Set 1: 60 kg × 12. Change', 'Reps', '1.5');
    expect(screen.getByLabelText('Reps')).toHaveAccessibleDescription('Enter a whole number from 0 to 1000.');
    expect(screen.getByLabelText('Reps')).toHaveFocus();
    expect(puts(opened)).toEqual([]);
  });

  it('can be loaded again without a connection', async () => {
    const { api, server, user } = open({}, { 'GET /api/workouts/workout-1': OFFLINE });
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    expect(api.count(FINISH)).toBe(0);
    api.set({ 'GET /api/workouts/workout-1': server.routes['GET /api/workouts/workout-1'] });
    await user.click(button('Try again'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Push' })).toBeVisible();
  });
});
