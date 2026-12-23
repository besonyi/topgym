import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SetInput, WorkoutView } from '@topgym/shared';
import { failure, fakeApi, lateAnswer, NO_CONTENT, OFFLINE, SIGNED_OUT } from '../../test/fakeApi';
import { fakeWorkout } from '../../test/fakeWorkout';
import { EXERCISES, person, program, PULL_UP, reps, workout, workoutBlock } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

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

const LOSES = 'Closing the app loses what is not saved.';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const sheet = () => screen.getByRole('dialog');
const puts = ({ api }: Pick<Opened, 'api'>) =>
  api.calls.filter(({ route }) => route.startsWith('PUT ')).map(({ body }) => body as SetInput);
/** Whether the browser asks before it closes the app. */
const asksToClose = () => {
  const event = new Event('beforeunload', { cancelable: true });
  fireEvent(window, event);
  return event.defaultPrevented;
};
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
    expect(screen.getByText(LOSES)).toBeVisible();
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
    expect(asksToClose()).toBe(false);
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
    const { user } = app;
    await user.click(await screen.findByRole('link', { name: 'Show' }));
    await screen.findByRole('heading', { name: 'This workout is finished' });
    // It cannot be added there any more.
    expect(screen.queryByRole('button', { name: /^Log it to/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Delete this set' }));
    expect(asksToClose()).toBe(false);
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
    await waitFor(() => expect(asksToClose()).toBe(false));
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
    expect(asksToClose()).toBe(false);
  });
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
    expect(asksToClose()).toBe(true);
    await app.user.click(button('Sign out'));
    await app.user.click(within(sheet()).getByRole('button', { name: 'Sign out' }));
    await screen.findByLabelText('Username');
    expect(asksToClose()).toBe(false);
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
    expect(asksToClose()).toBe(true);
  });

  it('asks as well where a new password has to be chosen first', async () => {
    const app = open({ [OUT]: NO_CONTENT });
    await leaveUnsaved(app);
    app.api.set({ 'GET /api/me': { ...MARA, mustChangePassword: true } });
    await act(() => app.client.invalidateQueries({ queryKey: ['me'] }));
    await app.user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(sheet()).toHaveTextContent('1 set is not saved yet');
  });
});

describe('when the sign-in ended on another screen', () => {
  const endSignIn = async (app: Opened) => {
    await leaveUnsaved(app);
    app.api.set({ 'GET /api/me': SIGNED_OUT, [PUT]: app.server.routes[PUT] });
    // Never settles: the sign-in it belongs to has ended.
    void app.client.invalidateQueries({ queryKey: ['me'] });
    await screen.findByLabelText('Username');
    expect(asksToClose()).toBe(true);
  };

  it('sets wait for the same person', async () => {
    const app = open();
    await endSignIn(app);
    expect(puts(app)).toHaveLength(1);
    await signIn(app, MARA);
    await waitFor(() => expect(app.server.now.blocks[0].sets).toHaveLength(1));
  });

  it('sets are gone for good as soon as someone else signs in', async () => {
    const app = open();
    await endSignIn(app);
    await signIn(app, IVO);
    await screen.findByRole('navigation');
    expect(asksToClose()).toBe(false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(puts(app)).toHaveLength(1);
  });
});

describe('closing the app', () => {
  it('is asked about from the moment a set is logged until it is saved', async () => {
    const late = lateAnswer();
    const app = open({ [PUT]: late.route });
    await screen.findByRole('heading', { level: 2, name: 'Barbell Bench Press' });
    expect(asksToClose()).toBe(false);
    await log(app);
    expect(asksToClose()).toBe(true);
    await waitFor(() => expect(puts(app)).toHaveLength(1));
    const { body, route } = app.api.calls.find((call) => call.route.startsWith('PUT '))!;
    await late.arrive(app.server.routes[PUT](body, route));
    await waitFor(() => expect(asksToClose()).toBe(false));
  });

  it('loses the sets that are not saved, and the workout says so', async () => {
    const app = open({ [PUT]: OFFLINE });
    await log(app);
    await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText(LOSES)).toBeVisible();
    await log(app);
    await screen.findByRole('button', { name: 'Show each set' });
    expect(screen.getByText(LOSES)).toBeVisible();
  });
});

it('writes nothing to localStorage when a set fails', async () => {
  const write = vi.spyOn(Storage.prototype, 'setItem');
  const app = open();
  await leaveUnsaved(app);
  expect(write).not.toHaveBeenCalled();
  expect(localStorage).toHaveLength(0);
});
