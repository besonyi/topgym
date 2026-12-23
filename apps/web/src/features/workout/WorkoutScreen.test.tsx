import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SetInput, WorkoutView } from '@topgym/shared';
import { failure, fakeApi, lateAnswer, NO_CONTENT, OFFLINE, SIGNED_OUT } from '../../test/fakeApi';
import { fakeWorkout } from '../../test/fakeWorkout';
import {
  ASSISTED_DIP,
  doneSet,
  DUMBBELL_ROW,
  EXERCISES,
  person,
  program,
  PULL_UP,
  reps,
  workout,
  workoutBlock,
} from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const SETS = '/api/workouts/workout-1/sets/*';
const PUT = `PUT ${SETS}`;
const FINISH = 'POST /api/workouts/workout-1/finish';
const SWAP = 'POST /api/workouts/workout-1/blocks/*/swap';

const bench = (more = {}) =>
  workoutBlock('barbell-bench-press', reps(3, 8, 12, 60_000), {
    lastSets: [10, 9, 8].map((count, at) => doneSet(`last-${at}`, count, 60_000, { position: at })),
    ...more,
  });
const pullUps = (more = {}) => workoutBlock('pull-up', reps(2, 6, 10, null), more);
const plank = (more = {}) => workoutBlock('plank', { kind: 'hold', sets: 1, seconds: 45, weightG: null }, more);

function open(first: Partial<WorkoutView> = { blocks: [bench(), pullUps(), plank()] }, more = {}, path = '/workout') {
  const server = fakeWorkout(workout(first));
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/programs': { programs: [program()] },
    'GET /api/exercises': { exercises: [...EXERCISES, DUMBBELL_ROW, PULL_UP, ASSISTED_DIP] },
    ...server.routes,
    ...more,
  });
  return { api, server, ...renderApp(path) };
}
type Opened = ReturnType<typeof open>;
type User = Opened['user'];

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByLabelText(name);
const sheet = () => screen.getByRole('dialog');
const showing = (name: string) => screen.findByRole('heading', { level: 2, name });
const puts = (api: Opened['api']) =>
  api.calls.filter(({ route }) => route.startsWith('PUT /api/workouts/')).map(({ route, body }) => ({
    id: route.split('/').at(-1),
    ...(body as SetInput),
  }));
async function type(user: User, name: string, text: string) {
  await user.clear(field(name));
  if (text) await user.type(field(name), text);
}
/** A moment passes, as in a gym: a second tap at once is not a set. */
const pause = () => vi.advanceTimersByTime(2000);
/** Taps the main button. */
async function tap(user: User, name: string | RegExp) {
  pause();
  await user.click(button(name));
}
const log = (user: User) => tap(user, 'Log set');
async function fromMenu(user: User, exercise: string, name: string | RegExp) {
  await user.click(button(`Change ${exercise}`));
  await user.click(within(sheet()).getByRole('button', { name }));
}
const signIn = async ({ api, user }: Opened, who = person()) => {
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
});

describe('logging', () => {
  it('takes one tap for a set done as planned', async () => {
    const { api, user } = open();
    await showing('Barbell Bench Press');
    expect(screen.getByText('Set 1 of 3')).toBeVisible();
    expect(screen.getByText('60 kg × 8–12')).toBeVisible();
    expect(screen.getByText('60 kg × 10')).toBeVisible();
    expect(field('Weight, kg')).toHaveValue('60');
    expect(field('Reps')).toHaveValue('10');
    await log(user);
    expect(screen.getByText('Set 2 of 3')).toBeVisible();
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(puts(api)[0]).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      blockId: 'today-barbell-bench-press',
      exerciseId: 'barbell-bench-press',
      position: 0,
      reps: 10,
      seconds: null,
      weightG: 60_000,
      warmUp: false,
    });
    expect(screen.getByText('Barbell Bench Press, set 1 logged.')).toBeInTheDocument();
  });

  it('takes a weight with a comma, keeps it for the next set, and lets the next be logged before the answer', async () => {
    const first = lateAnswer();
    const { api, server, user } = open(undefined, { [PUT]: first.route });
    await showing('Barbell Bench Press');
    await type(user, 'Weight, kg', '62,5');
    await log(user);
    expect(field('Weight, kg')).toHaveValue('62.5');
    expect(field('Reps')).toHaveValue('8');
    await user.click(button('More: Reps'));
    await user.click(button('Less: Weight, kg'));
    await log(user);
    expect(screen.getByText('Set 3 of 3')).toBeVisible();
    api.set({ [PUT]: server.routes[PUT] });
    await first.arrive(server.now);
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    expect(puts(api).map(({ weightG, reps, position }) => [weightG, reps, position])).toEqual([
      [62_500, 10, 0],
      [60_000, 9, 1],
    ]);
  });

  it('goes on to the next exercise by itself, back to one left out, and ends with finishing', async () => {
    const { api, user, path } = open({ blocks: [pullUps(), bench({ target: reps(1, 5, 5, 60_000) }), plank()] });
    await showing('Pull-Up');
    await user.click(button(/^Exercise 1 of 3/));
    await user.click(within(sheet()).getByRole('button', { name: /^Barbell Bench Press/ }));
    await showing('Barbell Bench Press');
    await log(user);
    await showing('Plank');
    expect(field('Seconds')).toHaveValue('45');
    expect(screen.queryByLabelText(/kg/)).not.toBeInTheDocument();
    await log(user);
    await showing('Pull-Up');
    await log(user);
    await log(user);
    await waitFor(() => expect(puts(api)).toHaveLength(4));
    expect(puts(api)[1]).toMatchObject({ reps: null, seconds: 45, weightG: null });
    expect(puts(api)[2]).toMatchObject({ reps: 6, seconds: null, weightG: null });
    await tap(user, 'Finish workout');
    await waitFor(() => expect(path()).toBe('/history/workout-1'));
    expect(api.count(FINISH)).toBe(1);
  });

  it('does not take a second tap at once for another set', async () => {
    const { api, user } = open();
    await showing('Barbell Bench Press');
    pause();
    await user.dblClick(button('Log set'));
    expect(screen.getByText('Set 2 of 3')).toBeVisible();
    await waitFor(() => expect(puts(api)).toHaveLength(1));
  });

  it('takes more sets than the target asks for', async () => {
    const { api, user } = open({ blocks: [bench({ target: reps(1, 5, 5, 60_000) }), plank()] });
    await showing('Barbell Bench Press');
    await log(user);
    await showing('Plank');
    await user.click(button(/^Exercise 2 of 2/));
    await user.click(within(sheet()).getByRole('button', { name: /^Barbell Bench Press/ }));
    await user.click(button('Add a set'));
    expect(screen.getByText('Set 2', { selector: 'p' })).toBeVisible();
    await log(user);
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    await tap(user, 'Next: Plank');
    await showing('Plank');
  });

  it('asks for a weight that is missing, and never sends null for it', async () => {
    const { api, user } = open({ blocks: [bench({ target: reps(3, 8, 12, null), lastSets: [] })] });
    await showing('Barbell Bench Press');
    await log(user);
    expect(field('Weight, kg')).toHaveAccessibleDescription('Enter the weight first. 0 is fine, too.');
    expect(field('Weight, kg')).toHaveFocus();
    expect(puts(api)).toEqual([]);
    await type(user, 'Weight, kg', '0');
    await log(user);
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(puts(api)[0].weightG).toBe(0);
  });

  it('says that the number is the help on an assisted machine', async () => {
    open({ blocks: [workoutBlock('assisted-dip-machine', reps(3, 8, 12, 20_000))] });
    await showing('Assisted Dip Machine');
    expect(field('Help, kg')).toHaveAccessibleDescription('How much the machine helps you: less is harder.');
    expect(screen.getByText('−20 kg × 8–12')).toBeVisible();
  });

  it('does not count a warm-up, and does not rest after it', async () => {
    const { api, user } = open();
    await showing('Barbell Bench Press');
    await type(user, 'Weight, kg', '20');
    pause();
    await user.click(button('Warm-up'));
    await tap(user, 'Log warm-up');
    expect(screen.getByText('Set 1 of 3')).toBeVisible();
    expect(field('Weight, kg')).toHaveValue('60');
    expect(button('Warm-up')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    await waitFor(() => expect(puts(api)[0]).toMatchObject({ warmUp: true, weightG: 20_000 }));
    await log(user);
    expect(screen.getByRole('timer')).toHaveTextContent('1:30');
  });

  it('corrects, marks and deletes a logged set', async () => {
    const { api, user } = open({ blocks: [bench({ sets: [doneSet('done-1', 10, 60_000)] })] });
    await showing('Barbell Bench Press');
    await user.click(button(/^Set 1: 60 kg × 10/));
    await user.click(within(sheet()).getByRole('button', { name: 'More: Weight, kg' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Save set' }));
    await user.click(await screen.findByRole('button', { name: /^Set 1: 62.5 kg × 10/ }));
    await user.click(within(sheet()).getByRole('button', { name: 'Warm-up' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Save set' }));
    expect(screen.getByText('Set 1 of 3')).toBeVisible();
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    expect(puts(api)[1]).toMatchObject({ id: 'done-1', weightG: 62_500, warmUp: true, position: 0 });
    await user.click(button(/^Warm-up: 62.5 kg × 10/));
    await user.click(within(sheet()).getByRole('button', { name: 'Delete this set' }));
    expect(screen.queryByRole('button', { name: /^Warm-up: / })).not.toBeInTheDocument();
    await waitFor(() => expect(api.calls.at(-1)?.route).toBe('DELETE /api/workouts/workout-1/sets/done-1'));
  });

  it('goes on in the middle after a reload', async () => {
    open({ blocks: [bench(), pullUps({ sets: [doneSet('done-1', 6, null)] }), plank()] });
    await showing('Pull-Up');
    expect(screen.getByText('Set 2 of 2')).toBeVisible();
  });

  it('starts a one-off workout with choosing an exercise', async () => {
    const { api, server, user } = open({ name: '', programId: null, blocks: [] });
    await user.click(await screen.findByRole('button', { name: /^Dumbbell Row/ }));
    await showing('Dumbbell Row');
    expect(screen.getByText('Set 1', { selector: 'p' })).toBeVisible();
    await type(user, 'Weight, kg', '22');
    await log(user);
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(puts(api)[0].blockId).toBe(server.now.blocks[0].id);
    expect(server.now.blocks[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(button('Add exercise')).toBeVisible();
    expect(button('Finish workout')).toBeVisible();
  });
});

describe('going to another exercise', () => {
  it('starts reading at its name', async () => {
    const { user } = open();
    await showing('Barbell Bench Press');
    await user.click(button(/^Exercise 1 of 3/));
    await user.click(within(sheet()).getByRole('button', { name: /^Plank/ }));
    await waitFor(async () => expect(await showing('Plank')).toHaveFocus());
  });

  it('does not log a set there when a finger lands twice', async () => {
    const sets = [1, 2, 3].map((at) => doneSet(`s${at}`, 10, 60_000, { position: at }));
    const { api, user } = open({ blocks: [bench({ sets }), plank()] });
    await showing('Plank');
    await user.click(button(/^Exercise 2 of 2/));
    await user.click(within(sheet()).getByRole('button', { name: /^Barbell Bench Press/ }));
    pause();
    await user.dblClick(button('Next: Plank'));
    await showing('Plank');
    expect(puts(api)).toEqual([]);
  });

  it('does not log a set when a finger lands twice on the last button of a sheet', async () => {
    const { api, user } = open({ blocks: [bench(), pullUps()] });
    await showing('Barbell Bench Press');
    await fromMenu(user, 'Barbell Bench Press', 'Remove exercise');
    await showing('Pull-Up');
    await user.click(button('Log set'));
    await user.click(button('Warm-up'));
    expect(button('Warm-up')).toHaveAttribute('aria-pressed', 'false');
    await user.click(button(/^Exercise 1 of 1/));
    await user.click(within(sheet()).getByRole('button', { name: 'Finish workout' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Go on training' }));
    await user.click(button('Log set'));
    expect(puts(api)).toEqual([]);
    await log(user);
    await waitFor(() => expect(puts(api)).toHaveLength(1));
  });

  it('does not log the extra set with the tap that asked for it', async () => {
    const { api, user } = open({ blocks: [bench({ target: reps(1, 5, 5, 60_000), sets: [doneSet('done-1', 5, 60_000)] })] });
    await showing('Barbell Bench Press');
    await tap(user, 'Add a set');
    await user.click(button('Log set'));
    expect(puts(api)).toEqual([]);
  });

  it('takes a set again soon after the clock of the phone was set back', async () => {
    const { api, user } = open();
    await showing('Barbell Bench Press');
    await log(user);
    pause();
    vi.setSystemTime(Date.now() - 3_600_000);
    await user.click(button('Log set'));
    await waitFor(() => expect(puts(api)).toHaveLength(2));
  });

  it('forgets what was typed for an exercise that is swapped', async () => {
    const { user } = open({ blocks: [bench()] });
    await showing('Barbell Bench Press');
    await type(user, 'Weight, kg', '77');
    await fromMenu(user, 'Barbell Bench Press', 'Swap exercise');
    await user.click(await within(sheet()).findByRole('button', { name: /^Plank/ }));
    await user.click(within(sheet()).getByRole('button', { name: 'Swap' }));
    await showing('Plank');
    expect(field('Seconds')).toHaveValue('30');
  });

  it('says what comes next when an exercise is done', async () => {
    const { user } = open({ blocks: [plank(), pullUps()] });
    await showing('Plank');
    await log(user);
    expect(await screen.findByText('Plank, set 1 logged. Next: Pull-Up')).toBeInTheDocument();
  });
});

describe('a set that is not saved', () => {
  it('says so, and is sent again with the same id', async () => {
    const { api, server, user } = open(undefined, { [PUT]: OFFLINE });
    await showing('Barbell Bench Press');
    await log(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved');
    expect(screen.getByText('Set 2 of 3')).toBeVisible();
    api.set({ [PUT]: server.routes[PUT] });
    await user.click(button('Retry'));
    await waitFor(() => expect(screen.queryByText(/Not saved/)).not.toBeInTheDocument());
    const [first, second] = puts(api);
    expect(second).toEqual(first);
    expect(server.now.blocks[0].sets).toHaveLength(1);
  });

  it('is stored once when only the answer to it was lost', async () => {
    const { api, server, user } = open();
    let isLost = true;
    api.set({
      [PUT]: (body: unknown, route: string) => {
        const answer = server.routes[PUT](body, route);
        return isLost ? OFFLINE : answer;
      },
    });
    await showing('Barbell Bench Press');
    await log(user);
    await screen.findByRole('button', { name: 'Retry' });
    expect(server.now.blocks[0].sets).toHaveLength(1);
    isLost = false;
    await user.click(button('Retry'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(puts(api)[1]).toEqual(puts(api)[0]);
    expect(server.now.blocks[0].sets).toHaveLength(1);
    expect(screen.getByText('Set 2 of 3')).toBeVisible();
  });

  it('is read out as one sentence, without its buttons', async () => {
    const { user } = open(undefined, { [PUT]: OFFLINE });
    await showing('Barbell Bench Press');
    await log(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Not saved: Barbell Bench Press, 60 kg × 10$/);
    await log(user);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/^2 sets are not saved$/));
  });

  it('is sent again by itself when the connection or the page comes back', async () => {
    const { api, server, user } = open(undefined, { [PUT]: OFFLINE });
    await showing('Barbell Bench Press');
    await log(user);
    await screen.findByRole('button', { name: 'Retry' });
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    await log(user);
    expect(await screen.findByRole('button', { name: 'Retry all' })).toBeVisible();
    // Each on its own, too.
    await user.click(button('Show each set'));
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2);
    api.set({ [PUT]: server.routes[PUT] });
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(server.now.blocks[0].sets).toHaveLength(2));
    expect(screen.queryByText(/Not saved/)).not.toBeInTheDocument();
  });

  it('keeps the workout from being finished', async () => {
    const { api, server, user } = open({ blocks: [plank()] }, { [PUT]: OFFLINE });
    await showing('Plank');
    await log(user);
    await screen.findByRole('button', { name: 'Retry' });
    await tap(user, 'Finish workout');
    expect(sheet()).toHaveTextContent('1 set is not saved yet');
    expect(api.count(FINISH)).toBe(0);
    api.set({ [PUT]: server.routes[PUT] });
    await user.click(within(sheet()).getByRole('button', { name: 'Retry' }));
    await user.click(await within(sheet()).findByRole('button', { name: 'Finish workout' }));
    await waitFor(() => expect(api.count(FINISH)).toBe(1));
  });

  it('stays through signing in again, and is sent then', async () => {
    const app = open(undefined, { [PUT]: SIGNED_OUT });
    const { api, server, user, path } = app;
    await showing('Barbell Bench Press');
    await type(user, 'Weight, kg', '62,5');
    api.set({ 'GET /api/me': SIGNED_OUT });
    await log(user);
    await screen.findByLabelText('Username');
    const late = lateAnswer();
    api.set({ [PUT]: late.route });
    await signIn(app);
    await showing('Barbell Bench Press');
    expect(path()).toBe('/workout');
    expect(screen.getByText('Set 2 of 3')).toBeVisible();
    expect(button(/^Set 1: 62.5 kg × 10/)).toBeVisible();
    expect(screen.getByRole('timer')).toBeVisible();
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    expect(puts(api)[1]).toEqual(puts(api)[0]);
    await late.arrive(server.now);
  });

  it('is sent again after a sign-in that ended while its request was on its way', async () => {
    const app = open(undefined, { [PUT]: lateAnswer().route });
    const { api, client, server, user } = app;
    await showing('Barbell Bench Press');
    await log(user);
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: ['me'] });
    await screen.findByLabelText('Username');
    api.set({ [PUT]: server.routes[PUT] });
    await signIn(app);
    await showing('Barbell Bench Press');
    await waitFor(() => expect(server.now.blocks[0].sets).toHaveLength(1));
    expect(puts(api)[1]).toEqual(puts(api)[0]);
  });

  it('is not given to someone else', async () => {
    const app = open(undefined, { [PUT]: SIGNED_OUT });
    const { api, user, router } = app;
    await showing('Barbell Bench Press');
    api.set({ 'GET /api/me': SIGNED_OUT });
    await log(user);
    await signIn(app, person({ id: 'p-ivo', username: 'ivo' }));
    await screen.findByRole('navigation');
    await act(() => router.navigate('/workout'));
    await showing('Barbell Bench Press');
    expect(screen.getByText('Set 1 of 3')).toBeVisible();
    expect(puts(api)).toHaveLength(1);
  });

  it('goes on being saved after leaving for Home and coming back', async () => {
    const { api, server, user } = open(undefined, { [PUT]: OFFLINE });
    await showing('Barbell Bench Press');
    await log(user);
    await screen.findByRole('button', { name: 'Retry' });
    await user.click(screen.getByRole('link', { name: 'Home' }));
    api.set({ [PUT]: server.routes[PUT] });
    await user.click(await screen.findByRole('link', { name: 'Continue workout' }));
    await showing('Barbell Bench Press');
    await waitFor(() => expect(server.now.blocks[0].sets).toHaveLength(1));
    expect(puts(api)[1].id).toBe(puts(api)[0].id);
  });
});

describe('an exercise that changed on another phone', () => {
  const swapElsewhere = ({ server }: Opened) =>
    server.change({ blocks: [workoutBlock('dumbbell-row', null, { id: 'today-barbell-bench-press' }), pullUps()] });

  it('never gets the set of another; that goes to its own exercise', async () => {
    const app = open();
    const { api, server, user } = app;
    await showing('Barbell Bench Press');
    swapElsewhere(app);
    await log(user);
    await showing('Dumbbell Row');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Barbell Bench Press, 60 kg × 10');
    const adding = lateAnswer();
    const ADD = 'POST /api/workouts/workout-1/blocks';
    api.set({ [ADD]: adding.route });
    await user.click(button('Log it to Barbell Bench Press'));
    expect(button('Log it to Barbell Bench Press')).toHaveAttribute('aria-busy', 'true');
    await adding.arrive(server.routes[ADD](api.lastBody(ADD), ADD));
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    const added = server.now.blocks.find(({ exerciseId }) => exerciseId === 'barbell-bench-press')!;
    expect(puts(api)[1]).toMatchObject({ blockId: added.id, exerciseId: 'barbell-bench-press', position: 0 });
    expect(server.now.blocks[0].sets).toEqual([]);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  describe('while it is added again', () => {
    const ADD = 'POST /api/workouts/workout-1/blocks';
    const LOG = 'Log it to Barbell Bench Press';
    /** Sets that wait because their exercise is gone, and an answer to adding it that is still to come. */
    const openWaiting = async (count: number) => {
      const app = open(undefined, { [PUT]: OFFLINE });
      await showing('Barbell Bench Press');
      for (let logged = 0; logged < count; logged++) await log(app.user);
      await screen.findByRole('alert');
      swapElsewhere(app);
      const adding = lateAnswer();
      app.api.set({ [PUT]: app.server.routes[PUT], [ADD]: adding.route });
      await act(() => app.client.invalidateQueries({ queryKey: ['workouts'] }));
      expect(await screen.findAllByRole('button', { name: LOG })).toHaveLength(count);
      const add = async () => {
        const answer = app.server.routes[ADD](app.api.lastBody(ADD), ADD);
        app.api.set({ [ADD]: app.server.routes[ADD] });
        await adding.arrive(answer);
      };
      const moved = () => puts(app.api).filter(({ blockId }) => blockId !== 'today-barbell-bench-press');
      return { ...app, add, moved };
    };
    const added = ({ server }: Pick<Opened, 'server'>) =>
      server.now.blocks.filter(({ exerciseId }) => exerciseId === 'barbell-bench-press');

    it.each<[string, (app: Opened) => Promise<void>]>([
      ['deleted', async ({ user }) => user.click(button('Delete this set'))],
      [
        'discarded with the workout',
        async ({ user }) => {
          await user.click(button(/^Exercise 1 of/));
          await user.click(within(sheet()).getByRole('button', { name: 'Discard workout' }));
          await user.click(within(sheet()).getByRole('button', { name: 'Discard workout' }));
        },
      ],
      [
        'given up by signing out',
        async ({ user }) => {
          await user.click(screen.getByRole('link', { name: 'Home' }));
          await user.click(await screen.findByRole('link', { name: 'Settings' }));
          await user.click(await screen.findByRole('button', { name: 'Sign out' }));
          await user.click(within(sheet()).getByRole('button', { name: 'Sign out' }));
          await screen.findByLabelText('Username');
        },
      ],
    ])('a set is not saved once it was %s', async (_how, giveUp) => {
      const app = await openWaiting(1);
      app.api.set({ 'DELETE /api/workouts/workout-1': NO_CONTENT, 'POST /api/auth/sign-out': NO_CONTENT });
      await app.user.click(button(LOG));
      await waitFor(() => expect(app.api.count(ADD)).toBe(1));
      await giveUp(app);
      await app.add();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(app.moved()).toEqual([]);
    });

    it('two sets are both on their way, and both land in the one exercise, one after the other', async () => {
      const app = await openWaiting(2);
      const [first, second] = screen.getAllByRole('button', { name: LOG });
      await app.user.click(first);
      await app.user.click(second);
      expect(first).toHaveAttribute('aria-busy', 'true');
      expect(second).toHaveAttribute('aria-busy', 'true');
      await app.add();
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(app.moved()).toHaveLength(2);
      expect(added(app)).toHaveLength(1);
      expect(added(app)[0].sets.map(({ position }) => position)).toEqual([0, 1]);
    });

    it('it is not added twice when someone left the screen meanwhile and taps again', async () => {
      const app = await openWaiting(2);
      await app.user.click(screen.getAllByRole('button', { name: LOG })[0]);
      await app.user.click(screen.getByRole('link', { name: 'Home' }));
      await app.user.click(await screen.findByRole('link', { name: 'Continue workout' }));
      const again = await screen.findAllByRole('button', { name: LOG });
      await app.user.click(again[0]);
      await app.user.click(again[1]);
      await app.add();
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(app.moved()).toHaveLength(2);
      expect(added(app)).toHaveLength(1);
      expect(added(app)[0].sets.map(({ position }) => position)).toEqual([0, 1]);
    });
  });

  const correct = async (user: User) => {
    await user.click(button(/^Set 1: 60 kg × 10/));
    await user.click(within(sheet()).getByRole('button', { name: 'More: Weight, kg' }));
  };
  const reload = (app: Opened) => act(() => app.client.invalidateQueries({ queryKey: ['workouts'] }));
  const withSet = () => ({ blocks: [bench({ sets: [doneSet('done-1', 10, 60_000)] }), pullUps()] });

  it('never gets the correction of a set of another', async () => {
    const app = open(withSet());
    await showing('Barbell Bench Press');
    await correct(app.user);
    swapElsewhere(app);
    await reload(app);
    await showing('Dumbbell Row');
    expect(within(sheet()).getByLabelText('Weight, kg')).toHaveValue('62.5');
    await app.user.click(within(sheet()).getByRole('button', { name: 'Save set' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Barbell Bench Press, 62.5 kg × 10');
    await waitFor(() => expect(puts(app.api)).toHaveLength(1));
    expect(puts(app.api)[0]).toMatchObject({ exerciseId: 'barbell-bench-press', blockId: 'today-barbell-bench-press' });
    expect(app.server.now.blocks[0].sets).toEqual([]);
  });

  it('leaves the open correction there when all exercises are gone', async () => {
    const app = open(withSet());
    await showing('Barbell Bench Press');
    await correct(app.user);
    app.server.change({ blocks: [] });
    await reload(app);
    await screen.findByRole('heading', { name: 'Choose an exercise' });
    expect(within(sheet()).getByLabelText('Weight, kg')).toHaveValue('62.5');
    await app.user.click(within(sheet()).getByRole('button', { name: 'Save set' }));
    expect(await screen.findByRole('button', { name: 'Log it to Barbell Bench Press' })).toBeVisible();
  });

  it('closes the question about one that is gone, instead of asking about the next', async () => {
    const app = open(withSet());
    await showing('Barbell Bench Press');
    await fromMenu(app.user, 'Barbell Bench Press', 'Remove exercise');
    app.server.change({ blocks: [pullUps()] });
    await reload(app);
    await showing('Pull-Up');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the set waiting when the exercise now in its place is removed', async () => {
    const app = open();
    await showing('Barbell Bench Press');
    swapElsewhere(app);
    await log(app.user);
    await showing('Dumbbell Row');
    await fromMenu(app.user, 'Dumbbell Row', 'Remove exercise');
    await showing('Pull-Up');
    expect(await screen.findByRole('button', { name: 'Log it to Barbell Bench Press' })).toBeVisible();
  });

  it('can also leave the set unsaved for good', async () => {
    const app = open();
    await showing('Barbell Bench Press');
    app.server.change({ blocks: [pullUps()] });
    await log(app.user);
    await app.user.click(await screen.findByRole('button', { name: 'Delete this set' }));
    expect(screen.queryByText(/Not saved/)).not.toBeInTheDocument();
    await showing('Pull-Up');
    expect(puts(app.api)).toHaveLength(1);
  });
});

describe('finishing', () => {
  it('asks first when sets of the program are left', async () => {
    const { api, user, path } = open({ blocks: [bench({ sets: [doneSet('done-1', 10, 60_000)] }), pullUps()] });
    await showing('Barbell Bench Press');
    await user.click(button(/^Exercise 1 of 2/));
    await user.click(within(sheet()).getByRole('button', { name: 'Finish workout' }));
    expect(sheet()).toHaveTextContent('4 sets of the program are left');
    expect(api.count(FINISH)).toBe(0);
    await user.click(within(sheet()).getByRole('button', { name: 'Finish anyway' }));
    await waitFor(() => expect(path()).toBe('/history/workout-1'));
  });

  it('says that an empty workout cannot be finished, and offers to discard it', async () => {
    const DISCARD = 'DELETE /api/workouts/workout-1';
    const { api, server, user, path } = open(undefined, { [DISCARD]: () => (server.change({ finishedAt: 'gone' }), NO_CONTENT) });
    await showing('Barbell Bench Press');
    await user.click(button(/^Exercise 1 of 3/));
    await user.click(within(sheet()).getByRole('button', { name: 'Finish workout' }));
    expect(sheet()).toHaveTextContent('Nothing is logged yet');
    await user.click(within(sheet()).getByRole('button', { name: 'Discard workout' }));
    await waitFor(() => expect(path()).toBe('/'));
    expect(api.count(DISCARD)).toBe(1);
    expect(await screen.findByRole('button', { name: 'Start Push' })).toBeVisible();
  });

  it('can be tried again after a lost answer', async () => {
    const { api, server, user, path } = open({ blocks: [plank()] }, { [FINISH]: OFFLINE });
    await showing('Plank');
    await log(user);
    await tap(user, 'Finish workout');
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    api.set({ [FINISH]: server.routes[FINISH] });
    await tap(user, 'Finish workout');
    await waitFor(() => expect(path()).toBe('/history/workout-1'));
  });

  it('says nothing more about a set that was not saved, once someone goes on training', async () => {
    const late = lateAnswer();
    const { api, user } = open({ blocks: [plank()] }, { [PUT]: late.route });
    await showing('Plank');
    await log(user);
    await tap(user, 'Finish workout');
    await late.arrive(OFFLINE);
    expect(await screen.findByRole('dialog', { name: 'Not everything is saved' })).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Go on training' }));

    expect(screen.queryByText('Something went wrong. Try again.')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved: Plank');
    expect(api.count(FINISH)).toBe(0);
  });

  it('does not move someone who left meanwhile, but no longer offers to continue', async () => {
    const late = lateAnswer();
    const done = { blocks: [plank({ sets: [{ ...doneSet('done-1', 0, null), reps: null, seconds: 45 }] })] };
    const { server, user, path } = open(done, { [FINISH]: late.route });
    await showing('Plank');
    await tap(user, 'Finish workout');
    await user.click(screen.getByRole('link', { name: 'Home' }));
    expect(await screen.findByRole('link', { name: 'Continue workout' })).toBeVisible();
    const summary = server.routes[FINISH](undefined, FINISH);
    await late.arrive(summary);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Continue workout' })).not.toBeInTheDocument());
    expect(path()).toBe('/');
  });

  it('asks before discarding, and says what is lost', async () => {
    const DISCARD = 'DELETE /api/workouts/workout-1';
    const { api, server, user, path } = open({ blocks: [bench({ sets: [doneSet('done-1', 10, 60_000)] })] }, {
      [DISCARD]: () => (server.change({ finishedAt: 'gone' }), NO_CONTENT),
    });
    await showing('Barbell Bench Press');
    await user.click(button(/^Exercise 1 of 1/));
    await user.click(within(sheet()).getByRole('button', { name: 'Discard workout' }));
    expect(sheet()).toHaveTextContent('The set you logged is deleted');
    expect(api.count(DISCARD)).toBe(0);
    await user.click(within(sheet()).getByRole('button', { name: 'Discard workout' }));
    await waitFor(() => expect(path()).toBe('/'));
  });

  it('on another phone is said, with a way to it', async () => {
    const { server, user } = open();
    await showing('Barbell Bench Press');
    server.change({ finishedAt: '2026-12-23T18:00:00.000Z' });
    await log(user);
    expect(await screen.findByText(/finished on another phone/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'See this workout' })).toHaveAttribute('href', '/history/workout-1');
  });
});

describe('changing the exercises', () => {
  const pick = async (user: User, name: string) =>
    user.click(await within(sheet()).findByRole('button', { name: new RegExp(`^${name}`) }));

  it('swaps for today only, unless the program is chosen', async () => {
    const { api, user } = open();
    await showing('Barbell Bench Press');
    await fromMenu(user, 'Barbell Bench Press', 'Swap exercise');
    await pick(user, 'Dumbbell Row');
    expect(screen.getByRole('radio', { name: 'Only today' })).toBeChecked();
    await user.click(button('Swap'));
    await showing('Dumbbell Row');
    expect(api.calls.find(({ route }) => route.endsWith('/swap'))?.body).toEqual({ exerciseId: 'dumbbell-row', permanent: false });

    await fromMenu(user, 'Dumbbell Row', 'Swap exercise');
    await pick(user, 'Assisted Dip');
    await user.click(screen.getByRole('radio', { name: 'Also in the program' }));
    await user.click(button('Swap'));
    await showing('Assisted Dip Machine');
    expect(api.calls.findLast(({ route }) => route.endsWith('/swap'))?.body).toMatchObject({ permanent: true });
  });

  it('offers the program only for an exercise that came from one', async () => {
    const { user } = open({ name: '', programId: null, blocks: [workoutBlock('dumbbell-row', null)] });
    await showing('Dumbbell Row');
    await fromMenu(user, 'Dumbbell Row', 'Swap exercise');
    await pick(user, 'Pull-Up');
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await user.click(button('Swap'));
    await showing('Pull-Up');
  });

  it.each([
    ['measure_mismatch', 400, /measured in another way/],
    ['duplicate_block', 400, /already has this exercise/],
    ['program_changed', 409, /program has changed/],
  ] as const)('says what %s means for a swap', async (code, status, text) => {
    const { user } = open(undefined, { [SWAP]: failure(status, code) });
    await showing('Barbell Bench Press');
    await fromMenu(user, 'Barbell Bench Press', 'Swap exercise');
    await pick(user, 'Dumbbell Row');
    await user.click(screen.getByRole('radio', { name: 'Also in the program' }));
    await user.click(button('Swap'));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent(text);
  });

  it('adds another exercise in place of a swap once there are sets', async () => {
    const { server, user } = open(undefined, { [SWAP]: failure(409, 'block_has_sets') });
    await showing('Barbell Bench Press');
    // Sets of another phone, which this one does not know of.
    await fromMenu(user, 'Barbell Bench Press', 'Swap exercise');
    await pick(user, 'Dumbbell Row');
    await user.click(button('Swap'));
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent('already has sets');
    await user.click(button('Add Dumbbell Row instead'));
    await showing('Dumbbell Row');
    expect(server.now.blocks.map(({ exerciseId }) => exerciseId).slice(0, 2)).toEqual(['barbell-bench-press', 'dumbbell-row']);

    await user.click(button(/^Exercise 2 of 4/));
    await user.click(within(sheet()).getByRole('button', { name: /^Barbell Bench Press/ }));
    await log(user);
    await fromMenu(user, 'Barbell Bench Press', 'Swap exercise');
    expect(sheet()).toHaveTextContent('already has sets');
    expect(within(sheet()).queryByLabelText('Search')).not.toBeInTheDocument();
  });

  it('moves, adds and removes, and asks before sets are lost', async () => {
    const { server, user } = open({ blocks: [bench({ sets: [doneSet('done-1', 10, 60_000)] }), pullUps()] });
    const order = () => server.now.blocks.map(({ exerciseId }) => exerciseId);
    await showing('Barbell Bench Press');
    await fromMenu(user, 'Barbell Bench Press', 'Move down');
    await waitFor(() => expect(order()).toEqual(['pull-up', 'barbell-bench-press']));
    expect(await within(sheet()).findByText('Exercise 2 of 2')).toBeVisible();
    await user.click(within(sheet()).getByRole('button', { name: 'Add exercise' }));
    await pick(user, 'Plank');
    await showing('Plank');
    expect(order()).toEqual(['pull-up', 'barbell-bench-press', 'plank']);
    await fromMenu(user, 'Plank', 'Remove exercise');
    await waitFor(() => expect(order()).toHaveLength(2));
    await showing('Barbell Bench Press');
    await fromMenu(user, 'Barbell Bench Press', 'Remove exercise');
    expect(order()).toHaveLength(2);
    expect(sheet()).toHaveTextContent('The set you logged for it is deleted');
    await user.click(within(sheet()).getByRole('button', { name: 'Remove exercise' }));
    await waitFor(() => expect(order()).toEqual(['pull-up']));
  });

  it('loads the workout again before a failed change is tried again', async () => {
    const ADD = 'POST /api/workouts/workout-1/blocks';
    const { api, server, user } = open({ blocks: [bench()] }, { [ADD]: OFFLINE });
    await showing('Barbell Bench Press');
    await fromMenu(user, 'Barbell Bench Press', 'Add exercise');
    await pick(user, 'Plank');
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent('No connection');
    const loaded = api.count('GET /api/workouts/current');
    api.set({ [ADD]: server.routes[ADD] });
    await pick(user, 'Plank');
    await showing('Plank');
    expect(api.count('GET /api/workouts/current')).toBeGreaterThan(loaded);
    const [first, second] = api.calls.filter(({ route }) => route === ADD).map(({ body }) => body);
    expect(second).toEqual(first);
  });
});
