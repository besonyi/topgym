import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SetInput, WorkoutView } from '@topgym/shared';
import { failure, fakeApi, lateAnswer, NO_CONTENT, OFFLINE, SIGNED_OUT } from '../../test/fakeApi';
import { fakeWorkout } from '../../test/fakeWorkout';
import { EXERCISES, person, program, PULL_UP, reps, workout, workoutBlock } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';
import { storeFor } from './storedSets';

const ID = 'a7a1b0de-52b4-4dd5-8f0e-9b1f0c1d2e01';
const BLOCK = 'd4c3b2a1-1111-4222-8333-444455556666';
const PUT = `PUT /api/workouts/${ID}/sets/*`;
const MARA = person({ id: 'c1f0a2de-0c86-4a53-9d2b-3a2f6f1f7a01' });
const IVO = person({ id: 'c1f0a2de-0c86-4a53-9d2b-3a2f6f1f7a02', username: 'ivo' });
const bench = (more = {}) => workoutBlock('barbell-bench-press', reps(3, 8, 12, 60_000), { id: BLOCK, ...more });

function open(more = {}, path = '/workout', first: Partial<WorkoutView> = { blocks: [bench()] }) {
  const server = fakeWorkout(workout({ id: ID, ...first }));
  const api = fakeApi({
    'GET /api/me': MARA,
    'GET /api/programs': { programs: [program()] },
    'GET /api/exercises': { exercises: [...EXERCISES, PULL_UP] },
    ...server.routes,
    ...more,
  });
  return { api, server, ...renderApp(path) };
}
type Opened = ReturnType<typeof open>;

/** The phone closes the app, and someone opens it again. */
const openAgain = (path = '/') => {
  cleanup();
  return renderApp(path);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const sheet = () => screen.getByRole('dialog');
const puts = ({ api }: Pick<Opened, 'api'>) =>
  api.calls.filter(({ route }) => route.startsWith('PUT ')).map(({ body }) => body as SetInput);
const stored = () => Object.keys(localStorage);
async function log({ user }: Pick<Opened, 'user'>) {
  await screen.findByRole('heading', { level: 2, name: 'Barbell Bench Press' });
  vi.advanceTimersByTime(2000);
  await user.click(button('Log set'));
}
async function goHome({ user }: Opened) {
  await user.click(screen.getByRole('link', { name: 'Home' }));
  await screen.findByRole('navigation');
}
/** Logs a set without a connection, and leaves the workout. */
async function leaveUnsaved(app: Opened) {
  app.api.set({ [PUT]: OFFLINE });
  await log(app);
  await screen.findByRole('button', { name: 'Retry' });
  await goHome(app);
}
/** What another tab stores for this person. */
const otherTab = storeFor(MARA.id, ID);
const setOf = (more = {}) => ({
  id: '0b9f4c1e-7a53-4c7e-8a5d-000000000001',
  blockId: BLOCK,
  exerciseId: 'barbell-bench-press',
  position: 0,
  reps: 8,
  seconds: null,
  weightG: 60_000,
  warmUp: false,
  ...more,
});
const online = () => fireEvent(window, new Event('online'));
const noAlert = () => waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
/** Whether the browser asks before it closes the app. */
const asksToClose = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
const CLOSING = 'Closing the app loses what is not saved.';
const signIn = async ({ api, user }: Pick<Opened, 'api' | 'user'>, who: typeof MARA) => {
  await user.type(await screen.findByLabelText('Username'), who.username);
  await user.type(screen.getByLabelText('Password'), 'a long password');
  api.set({ 'POST /api/auth/sign-in': who, 'GET /api/me': who });
  await user.click(button('Sign in'));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: new Date('2026-12-23T17:20:00.000Z') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('after leaving the workout', () => {
  it('Home says what is not saved, and leads to it', async () => {
    const app = open();
    await leaveUnsaved(app);
    expect(await screen.findByRole('alert')).toHaveTextContent('1 set is not saved');
    expect(screen.queryByText('No sets logged yet')).not.toBeInTheDocument();
    await app.user.click(screen.getByRole('link', { name: 'Show' }));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible();
    expect(screen.getByText('Set 2 of 3')).toBeVisible();
  });

  it.each([
    ['the connection returns', () => fireEvent(window, new Event('online'))],
    ['the page is looked at again', () => fireEvent(document, new Event('visibilitychange'))],
  ])('sets are sent again when %s', async (_when, happens) => {
    const app = open();
    await leaveUnsaved(app);
    await screen.findByRole('alert');
    app.api.set({ [PUT]: app.server.routes[PUT] });
    happens();
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(stored()).toEqual([]);
  });

  it('a workout finished elsewhere still gets them, without ending the one in progress', async () => {
    const app = open();
    await leaveUnsaved(app);
    app.server.change({ finishedAt: '2026-12-23T18:00:00.000Z' });
    const next = workout({ id: 'a7a1b0de-52b4-4dd5-8f0e-9b1f0c1d2e02', name: 'Pull' });
    app.api.set({ 'GET /api/workouts/current': next, [PUT]: app.server.routes[PUT] });
    await act(() => app.client.invalidateQueries({ queryKey: ['workouts'] }));
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
    expect(await screen.findByRole('link', { name: 'Continue workout' })).toBeVisible();
    expect(app.client.getQueryData(['workouts', 'current'])).toEqual(next);
  });

  it('one whose exercise is gone from a finished workout stays until someone decides', async () => {
    const app = open();
    await leaveUnsaved(app);
    app.server.change({ finishedAt: '2026-12-23T18:00:00.000Z', blocks: [workoutBlock('pull-up', null)] });
    app.api.set({ [PUT]: app.server.routes[PUT] });
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(puts(app)).toHaveLength(2));
    cleanup();
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'Show' }));
    await screen.findByRole('heading', { name: 'This workout is finished' });
    // It cannot be added there any more.
    expect(screen.queryByRole('button', { name: /^Log it to/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Delete this set' }));
    expect(stored()).toEqual([]);
    await user.click(screen.getByRole('link', { name: 'Go to Home' }));
    await screen.findByRole('navigation');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('one that moved to another place in a finished workout can be logged there', async () => {
    const app = open();
    await leaveUnsaved(app);
    const other = 'd4c3b2a1-1111-4222-8333-444455557777';
    app.server.change({ finishedAt: '2026-12-23T18:00:00.000Z', blocks: [bench({ id: other })] });
    app.api.set({ [PUT]: app.server.routes[PUT] });
    await app.user.click(await screen.findByRole('link', { name: 'Show' }));
    const log = await screen.findByRole('button', { name: 'Log it to Barbell Bench Press' });
    // Looking again for a workout in progress takes nothing off the screen.
    app.api.set({ 'GET /api/workouts/current': lateAnswer().route });
    void app.client.invalidateQueries({ queryKey: ['workouts', 'current'] });
    await waitFor(() => expect(app.client.isFetching()).toBe(1));
    expect(log).toBeVisible();
    await app.user.click(log);
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
    await waitFor(() => expect(stored()).toEqual([]));
  });

  it('one of a discarded workout stays until it is deleted', async () => {
    const app = open();
    await leaveUnsaved(app);
    const gone = failure(404, 'not_found');
    app.api.set({ 'GET /api/workouts/current': null, [`GET /api/workouts/${ID}`]: gone, [PUT]: gone });
    await app.user.click(await screen.findByRole('link', { name: 'Show' }));
    await screen.findByRole('heading', { name: 'This workout is gone' });
    await app.user.click(await screen.findByRole('button', { name: 'Delete this set' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(stored()).toEqual([]);
  });
});

describe('one that is refused for good', () => {
  const finish = (app: Opened, refusal: unknown) => {
    app.server.change({ finishedAt: '2026-12-23T18:00:00.000Z' });
    app.api.set({ [PUT]: refusal });
  };

  it('can be deleted from a finished workout', async () => {
    const app = open();
    await leaveUnsaved(app);
    finish(app, failure(400, 'validation'));
    await app.user.click(await screen.findByRole('link', { name: 'Show' }));
    await app.user.click(await screen.findByRole('button', { name: 'Delete this set' }));
    await noAlert();
    expect(stored()).toEqual([]);
    // An earlier version of it may be there.
    expect(app.api.calls.filter(({ route }) => route.startsWith('DELETE '))).toHaveLength(1);
  });

  it.each([
    ['without a connection', OFFLINE],
    ['when the API has a problem', failure(500, 'internal')],
    ['when it is not allowed now', failure(403, 'forbidden')],
  ])('is not one that failed %s', async (_why, refusal) => {
    const app = open();
    await leaveUnsaved(app);
    finish(app, refusal);
    await app.user.click(await screen.findByRole('link', { name: 'Show' }));
    await screen.findByRole('heading', { name: 'This workout is finished' });
    await waitFor(() => expect(button('Retry')).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Delete this set' })).not.toBeInTheDocument();
  });
});

describe('with another tab', () => {
  it('a set that was dealt with there is not sent again, and the workout is loaded', async () => {
    const app = open();
    await leaveUnsaved(app);
    // Sent there, and corrected.
    localStorage.clear();
    app.server.change({ blocks: [bench({ sets: [{ ...setOf({ reps: 11 }), loggedAt: '2026-12-23T17:21:00.000Z' }] })] });
    app.api.set({ [PUT]: app.server.routes[PUT] });
    online();
    await noAlert();
    expect(puts(app)).toHaveLength(1);
    expect(app.server.now.blocks[0].sets.map(({ reps }) => reps)).toEqual([11]);
    await app.user.click(screen.getByRole('link', { name: 'Continue workout' }));
    expect(await screen.findByRole('button', { name: 'Set 1: 60 kg × 11. Change' })).toBeVisible();
  });

  it('a set stays until the workout can be loaded that has it, and is not sent meanwhile', async () => {
    const app = open();
    await leaveUnsaved(app);
    localStorage.clear();
    app.api.set({ [PUT]: app.server.routes[PUT], [`GET /api/workouts/${ID}`]: OFFLINE });
    online();
    await waitFor(() => expect(app.api.count(`GET /api/workouts/${ID}`)).toBe(1));
    expect(screen.getByRole('alert')).toHaveTextContent('1 set is not saved');
    app.api.set({ [`GET /api/workouts/${ID}`]: app.server.routes[`GET /api/workouts/${ID}`] });
    online();
    await noAlert();
    expect(puts(app)).toHaveLength(1);
  });

  it('a set that was changed there is sent as it is now', async () => {
    const app = open();
    await leaveUnsaved(app);
    const [key] = stored();
    localStorage.setItem(key, localStorage.getItem(key)!.replace(/"reps":\d+/, '"reps":11'));
    app.api.set({ [PUT]: app.server.routes[PUT] });
    online();
    await waitFor(() => expect(app.server.now.blocks[0].sets.map(({ reps }) => reps)).toEqual([11]));
    await noAlert();
    expect(stored()).toEqual([]);
  });

  it.each([
    ['the connection returns', online],
    ['the page is looked at again', () => fireEvent(document, new Event('visibilitychange'))],
    ['it is stored', () => fireEvent(window, new StorageEvent('storage'))],
  ])('a set stored there is sent and shown once when %s', async (_when, happens) => {
    const app = open();
    await screen.findByRole('heading', { level: 2, name: 'Barbell Bench Press' });
    otherTab.write({ set: setOf(), deleted: false });
    happens();
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
    // The other tab sent it, too.
    happens();
    expect(await screen.findByRole('button', { name: 'Set 1: 60 kg × 8. Change' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(app.server.now.blocks[0].sets).toHaveLength(1);
    expect(stored()).toEqual([]);
  });

  it('a set stored there is asked about before signing out', async () => {
    const app = open({ 'POST /api/auth/sign-out': NO_CONTENT }, '/settings');
    const signOut = await screen.findByRole('button', { name: 'Sign out' });
    otherTab.write({ set: setOf(), deleted: false });
    await app.user.click(signOut);
    expect(sheet()).toHaveTextContent('1 set is not saved yet. It is lost when you sign out.');
    expect(app.api.count('POST /api/auth/sign-out')).toBe(0);
    expect(stored()).toHaveLength(1);
  });
});

it('an older version is not sent over a correction whose answer was lost', async () => {
  otherTab.write({ set: setOf({ reps: 9 }), deleted: false });
  const sets = [{ ...setOf(), loggedAt: '2026-12-23T17:10:00.000Z' }];
  const app = open({ [PUT]: OFFLINE }, `/history/${ID}`, {
    finishedAt: '2026-12-23T18:00:00.000Z',
    blocks: [bench({ sets })],
  });
  await app.user.click(await screen.findByRole('button', { name: 'Set 1: 60 kg × 8. Change' }));
  await app.user.clear(screen.getByLabelText('Reps'));
  await app.user.type(screen.getByLabelText('Reps'), '11');
  app.api.set({
    [PUT]: (body: unknown, route: string) => (app.server.routes[PUT](body, route), OFFLINE),
  });
  await app.user.click(button('Save set'));
  await within(sheet()).findByRole('alert');
  expect(screen.getByLabelText('Reps')).toHaveValue('11');
  app.api.set({ [PUT]: app.server.routes[PUT] });
  const sent = puts(app).length;
  online();
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  expect(puts(app)).toHaveLength(sent);
  expect(app.server.now.blocks[0].sets.map(({ reps }) => reps)).toEqual([11]);
});

it('sends what failed without a connection as soon as another set gets through', async () => {
  const app = open({ [PUT]: OFFLINE });
  await log(app);
  await screen.findByRole('button', { name: 'Retry' });
  app.api.set({ [PUT]: app.server.routes[PUT] });
  await log(app);
  await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(2));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

describe('signing out', () => {
  const OUT = 'POST /api/auth/sign-out';
  const toSettings = async (app: Opened) => {
    await app.user.click(screen.getByRole('link', { name: 'Settings' }));
    await app.user.click(await screen.findByRole('button', { name: 'Sign out' }));
  };

  it('asks first while something is not saved, and then forgets it', async () => {
    const app = open({ [OUT]: NO_CONTENT });
    await leaveUnsaved(app);
    await toSettings(app);
    expect(sheet()).toHaveTextContent('1 set is not saved yet. It is lost when you sign out.');
    await app.user.click(within(sheet()).getByRole('button', { name: 'Stay signed in' }));
    expect(app.api.count(OUT)).toBe(0);
    expect(stored()).toHaveLength(1);
    await app.user.click(button('Sign out'));
    await app.user.click(within(sheet()).getByRole('button', { name: 'Sign out' }));
    await screen.findByLabelText('Username');
    expect(stored()).toEqual([]);
    await signIn(app, MARA);
    await screen.findByRole('navigation');
    expect(puts(app)).toHaveLength(1);
  });

  it('keeps it when the answer is that there is no connection', async () => {
    const app = open({ [OUT]: OFFLINE });
    await leaveUnsaved(app);
    await toSettings(app);
    await app.user.click(within(sheet()).getByRole('button', { name: 'Sign out' }));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent('No connection');
    expect(stored()).toHaveLength(1);
  });

  const signOut = async (app: Opened) => {
    await toSettings(app);
    await app.user.click(within(sheet()).getByRole('button', { name: 'Sign out' }));
  };
  const askWhoItIs = (app: Opened) => void app.client.invalidateQueries({ queryKey: ['me'] });

  it('forgets it when only the answer was lost', async () => {
    const app = open();
    app.api.set({ [OUT]: () => (app.api.set({ 'GET /api/me': SIGNED_OUT }), OFFLINE) });
    await leaveUnsaved(app);
    await signOut(app);
    await screen.findByLabelText('Username');
    expect(stored()).toEqual([]);
    await signIn(app, MARA);
    await screen.findByRole('navigation');
    expect(app.path()).toBe('/');
    expect(puts(app)).toHaveLength(1);
  });

  it('forgets it, too, when the lost answer is noticed on another screen', async () => {
    const app = open({ [OUT]: OFFLINE });
    await leaveUnsaved(app);
    app.api.set({ 'GET /api/me': OFFLINE });
    await signOut(app);
    await within(sheet()).findByRole('alert');
    await app.user.click(within(sheet()).getByRole('button', { name: 'Stay signed in' }));
    await goHome(app);
    app.api.set({ 'GET /api/me': SIGNED_OUT });
    askWhoItIs(app);
    await screen.findByLabelText('Username');
    expect(stored()).toEqual([]);
  });

  it('keeps it when the sign-in went on after all and ends later', async () => {
    const app = open({ [OUT]: OFFLINE });
    await leaveUnsaved(app);
    const before = app.api.count('GET /api/me');
    await signOut(app);
    await within(sheet()).findByRole('alert');
    await waitFor(() => expect(app.api.count('GET /api/me')).toBeGreaterThan(before));
    await waitFor(() => expect(app.client.isFetching()).toBe(0));
    app.api.set({ 'GET /api/me': SIGNED_OUT });
    askWhoItIs(app);
    await screen.findByLabelText('Username');
    expect(stored()).toHaveLength(1);
  });

  it('keeps it when more was logged since', async () => {
    const app = open({ [OUT]: OFFLINE });
    await leaveUnsaved(app);
    app.api.set({ 'GET /api/me': OFFLINE });
    await signOut(app);
    await within(sheet()).findByRole('alert');
    await app.user.click(within(sheet()).getByRole('button', { name: 'Stay signed in' }));
    await goHome(app);
    await app.user.click(await screen.findByRole('link', { name: 'Continue workout' }));
    await log(app);
    await waitFor(() => expect(stored()).toHaveLength(2));
    app.api.set({ 'GET /api/me': SIGNED_OUT });
    askWhoItIs(app);
    await screen.findByLabelText('Username');
    expect(stored()).toHaveLength(2);
  });

  it('asks as well where a new password has to be chosen first', async () => {
    const app = open({ [OUT]: NO_CONTENT });
    await leaveUnsaved(app);
    app.api.set({ 'GET /api/me': { ...MARA, mustChangePassword: true } });
    openAgain();
    await app.user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(sheet()).toHaveTextContent('1 set is not saved yet');
  });
});

describe('after the phone closed the app', () => {
  it('a set that was on its way is sent again, with the same id', async () => {
    const app = open({ [PUT]: lateAnswer().route });
    await log(app);
    await waitFor(() => expect(puts(app)).toHaveLength(1));
    app.api.set({ [PUT]: app.server.routes[PUT] });
    openAgain();
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
    const [first, second] = app.api.calls.filter(({ route }) => route.startsWith('PUT '));
    expect(second).toEqual(first);
    await waitFor(() => expect(stored()).toEqual([]));
  });

  it('is stored before it is sent', async () => {
    const before: number[] = [];
    const app = open();
    app.api.set({ [PUT]: () => (before.push(stored().length), OFFLINE) });
    await log(app);
    await waitFor(() => expect(before).toEqual([1]));
  });

  it('a set deleted without a connection is deleted on the server', async () => {
    const DELETE = `DELETE /api/workouts/${ID}/sets/*`;
    const sets = [{ ...setOf(), loggedAt: '2026-12-23T17:10:00.000Z' }];
    const app = open({ [DELETE]: OFFLINE }, '/workout', { blocks: [bench({ sets })] });
    await app.user.click(await screen.findByRole('button', { name: 'Set 1: 60 kg × 8. Change' }));
    await app.user.click(button('Delete this set'));
    await screen.findByText(/^Not deleted: /);
    expect(app.server.now.blocks[0].sets).toHaveLength(1);
    app.api.set({ [DELETE]: app.server.routes[DELETE] });
    openAgain();
    await waitFor(() => expect(app.server.now.blocks[0].sets).toEqual([]));
    await waitFor(() => expect(stored()).toEqual([]));
    expect(puts(app)).toEqual([]);
  });

  it('a set was stored once, however often it was tried', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    await app.user.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(puts(app)).toHaveLength(2));
    online();
    await waitFor(() => expect(puts(app)).toHaveLength(3));
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('a set that still fails is shown on Home and in the workout', async () => {
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    const { user } = openAgain();
    expect(await screen.findByRole('alert')).toHaveTextContent('1 set is not saved');
    await user.click(await screen.findByRole('link', { name: 'Continue workout' }));
    expect(await screen.findByText('Set 2 of 3')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  it('waits for the same person to sign in again', async () => {
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    await waitFor(() => expect(puts(app)).toHaveLength(1));
    app.api.set({ 'GET /api/me': SIGNED_OUT, [PUT]: app.server.routes[PUT] });
    const { user } = openAgain();
    await screen.findByLabelText('Username');
    expect(puts(app)).toHaveLength(1);
    await signIn({ ...app, user }, MARA);
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
  });

  it('is gone for good as soon as someone else signs in', async () => {
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    await waitFor(() => expect(stored()).toHaveLength(1));
    app.api.set({ 'GET /api/me': SIGNED_OUT });
    const { user } = openAgain();
    await signIn({ ...app, user }, IVO);
    await screen.findByRole('navigation');
    expect(stored()).toEqual([]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(puts(app)).toHaveLength(1);
  });

  it('starts as always with broken content', async () => {
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    await waitFor(() => expect(stored()).toHaveLength(1));
    localStorage.setItem(stored()[0], '{"set":');
    openAgain();
    expect(await screen.findByRole('link', { name: 'Continue workout' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(puts(app)).toHaveLength(1);
  });
});

it('saves as before when the storage throws', async () => {
  for (const name of ['getItem', 'setItem', 'removeItem', 'key'] as const) {
    vi.spyOn(Storage.prototype, name).mockImplementation(() => {
      throw new DOMException('no', 'SecurityError');
    });
  }
  const app = open({ [PUT]: OFFLINE });
  await log(app);
  await screen.findByRole('button', { name: 'Retry' });
  app.api.set({ [PUT]: app.server.routes[PUT] });
  await app.user.click(button('Retry'));
  await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
  expect(screen.queryByText(/error|wrong/i)).not.toBeInTheDocument();
});

describe('closing the app', () => {
  it('is warned about while a set is in memory only', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    expect(await screen.findByText(CLOSING)).toBeVisible();
    await goHome(app);
    expect(await screen.findByText(CLOSING)).toBeVisible();
    expect(asksToClose()).toBe(true);
    // No other tab ever had it, so it is not given up for being nowhere in the storage.
    full.mockRestore();
    app.api.set({ [PUT]: app.server.routes[PUT] });
    online();
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
    await noAlert();
    expect(asksToClose()).toBe(false);
  });

  it('is not when the phone keeps the set', async () => {
    const app = open();
    await leaveUnsaved(app);
    await screen.findByRole('alert');
    expect(screen.queryByText(CLOSING)).not.toBeInTheDocument();
    expect(asksToClose()).toBe(false);
  });
});
