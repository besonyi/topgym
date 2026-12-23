import { act, screen, waitFor } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './api';
import { failure, fakeApi, lateAnswer, NO_CONTENT, SIGNED_OUT } from './test/fakeApi';
import { EXERCISES, person, program, workout } from './test/fixtures';
import { renderApp } from './test/renderApp';

const MARA = person();
const IVO = person({ id: 'p-ivo', username: 'ivo' });
const ivosProgram = program({ id: 'program-ivo', name: 'Summer strength' });

/** Mara is signed in; Ivo is who signs in next. */
const twoPeople = (more: Record<string, unknown> = {}) => {
  const api = fakeApi({
    'GET /api/me': MARA,
    'GET /api/programs': { programs: [program()] },
    'GET /api/workouts/current': null,
    'GET /api/exercises': { exercises: EXERCISES },
    'POST /api/auth/sign-out': () => {
      api.set({ 'GET /api/me': SIGNED_OUT });
      return NO_CONTENT;
    },
    'POST /api/auth/sign-in': () => {
      api.set({ 'GET /api/me': IVO, 'GET /api/programs': { programs: [ivosProgram] } });
      return IVO;
    },
    ...more,
  });
  return api;
};

type User = ReturnType<typeof renderApp>['user'];

async function changePeople(user: User) {
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  await user.click(await screen.findByRole('button', { name: 'Sign out' }));
  await user.type(await screen.findByLabelText('Username'), 'ivo');
  await user.type(screen.getByLabelText('Password'), 'a long password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByText('Summer strength');
}

const inCache = (client: QueryClient) => JSON.stringify(client.getQueryCache().getAll().map(({ state }) => state.data));

describe('when someone else signs in', () => {
  it('a workout that was still being started is not theirs', async () => {
    const start = lateAnswer();
    twoPeople({ 'POST /api/workouts': start.route });
    const { user, client, path } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Start Push' }));
    await changePeople(user);

    await start.arrive(workout({ id: 'workout-of-mara' }));
    expect(path()).toBe('/');
    expect(client.getQueryData(queryKeys.currentWorkout)).toBeNull();
    expect(inCache(client)).not.toContain('workout-of-mara');
    expect(screen.getByRole('button', { name: 'Start Push' })).toBeVisible();
  });

  it('a late answer to the sign-in before does not sign them out', async () => {
    const start = lateAnswer();
    const programs = lateAnswer();
    const api = twoPeople({ 'POST /api/workouts': start.route });
    const { user, client } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Start Push' }));
    api.set({ 'GET /api/programs': programs.route });
    void client.invalidateQueries({ queryKey: queryKeys.programs });
    await changePeople(user);

    await start.arrive(SIGNED_OUT);
    await programs.arrive(failure(403, 'password_change_required'));
    expect(screen.getByText('Summer strength')).toBeVisible();
    expect(client.getQueryData(queryKeys.me)).toEqual(IVO);
  });

  it('in a second tab, this one forgets the person before and starts at Home', async () => {
    const api = twoPeople();
    const { client, user, path } = renderApp();
    await screen.findByText('Winter strength');
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    await screen.findByText('Signed in as mara');
    expect(inCache(client)).toContain('Winter strength');

    const programs = lateAnswer();
    api.set({ 'GET /api/me': IVO, 'GET /api/programs': programs.route });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await waitFor(() => expect(path()).toBe('/'));
    expect(inCache(client)).not.toContain('Winter strength');
    expect(screen.queryByText('Winter strength')).not.toBeInTheDocument();
    await programs.arrive({ programs: [ivosProgram] });
    expect(await screen.findByText('Summer strength')).toBeVisible();
  });

  it('in a second tab, unsaved changes do not keep them on the first one\'s address', async () => {
    const api = twoPeople({ 'GET /api/programs/program-1': program() });
    const { client, user, path } = renderApp('/programs/program-1');
    await user.type(await screen.findByLabelText('Program name'), ' 2');
    api.set({
      'GET /api/me': IVO,
      'GET /api/programs': { programs: [ivosProgram] },
      'GET /api/programs/program-1': failure(404, 'not_found'),
    });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    expect(await screen.findByText('Summer strength')).toBeVisible();
    expect(path()).toBe('/');
  });

  it('in a second tab, what was asked before is ignored', async () => {
    const start = lateAnswer();
    const api = twoPeople({ 'POST /api/workouts': start.route });
    const { client, user, path } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Start Push' }));
    api.set({ 'GET /api/me': IVO, 'GET /api/programs': { programs: [ivosProgram] } });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await screen.findByText('Summer strength');
    await start.arrive(workout({ id: 'workout-of-mara' }));
    expect(path()).toBe('/');
    expect(inCache(client)).not.toContain('workout-of-mara');
  });

  it('in a second tab, they are noticed even when the app asks twice at once', async () => {
    const asked = [lateAnswer(), lateAnswer()];
    const api = twoPeople();
    const { client } = renderApp();
    await screen.findByText('Winter strength');
    api.set({ 'GET /api/programs': { programs: [ivosProgram] } });
    for (const { route } of asked) {
      api.set({ 'GET /api/me': route });
      void client.invalidateQueries({ queryKey: queryKeys.me });
    }
    for (const { arrive } of asked) await arrive(IVO);
    expect(await screen.findByText('Summer strength')).toBeVisible();
    expect(client.getQueryData(queryKeys.me)).toEqual(IVO);
    expect(inCache(client)).not.toContain('Winter strength');
  });
});

describe('the same person', () => {
  it('gets their screens when the app finds out who it is before signing in is answered', async () => {
    const signIn = lateAnswer();
    const programs = lateAnswer();
    const api = twoPeople({
      'GET /api/me': SIGNED_OUT,
      'GET /api/programs': programs.route,
      'POST /api/auth/sign-in': signIn.route,
    });
    const { client, user } = renderApp();
    await user.type(await screen.findByLabelText('Username'), 'mara');
    await user.type(screen.getByLabelText('Password'), 'a long password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    api.set({ 'GET /api/me': MARA });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await screen.findByRole('navigation');
    // Nothing else is still to come that would draw Home again.
    await waitFor(() => expect(client.isFetching()).toBe(1));

    await signIn.arrive(MARA);
    await programs.arrive({ programs: [program()] });
    expect(await screen.findByText('Winter strength')).toBeVisible();
  });

  it('starts at Home after signing out, even if another answer said so first', async () => {
    const signOut = lateAnswer();
    const api = twoPeople({ 'POST /api/auth/sign-out': signOut.route, 'POST /api/auth/sign-in': MARA });
    const { client, user, path } = renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await user.type(await screen.findByLabelText('Username'), 'mara');
    await signOut.arrive(NO_CONTENT);
    await user.type(screen.getByLabelText('Password'), 'a long password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Winter strength')).toBeVisible();
    expect(path()).toBe('/');
  });
});

describe('a sign-in that ended', () => {
  it('stops what a callback was still waiting for', async () => {
    const programs = lateAnswer();
    const api = twoPeople();
    const { client } = renderApp();
    await screen.findByText('Winter strength');
    api.set({ 'GET /api/programs': programs.route });
    const goOn = vi.fn();
    void client.invalidateQueries({ queryKey: queryKeys.programs }).then(goOn);
    void client.fetchQuery({ queryKey: ['programs', 'x'], queryFn: programs.route }).then(goOn, goOn);

    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await screen.findByRole('button', { name: 'Sign in' });
    await programs.arrive({ programs: [] });
    expect(goOn).not.toHaveBeenCalled();
  });

  it('does not keep signing in from being answered', async () => {
    const api = twoPeople({ 'GET /api/me': SIGNED_OUT });
    const signIn = lateAnswer();
    api.set({ 'POST /api/auth/sign-in': signIn.route });
    const { client, user } = renderApp();
    await user.type(await screen.findByLabelText('Username'), 'ivo');
    await user.type(screen.getByLabelText('Password'), 'a long password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    // Coming back to the app asks again who is signed in: still nobody.
    await act(() => client.invalidateQueries({ queryKey: queryKeys.me }));
    api.set({ 'GET /api/me': IVO });
    await signIn.arrive(IVO);
    expect(await screen.findByRole('navigation')).toBeVisible();
  });
});
