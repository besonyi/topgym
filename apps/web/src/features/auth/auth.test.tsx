import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { queryKeys } from '../../api';
import { failure, fakeApi, NO_CONTENT, OFFLINE, SIGNED_OUT } from '../../test/fakeApi';
import { EXERCISES, person, program } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const DATA = {
  'GET /api/programs': { programs: [] },
  'GET /api/workouts/current': null,
  'GET /api/exercises': { exercises: EXERCISES },
};
const signInHeading = () => screen.findByRole('button', { name: 'Sign in' });

async function signIn(user: ReturnType<typeof renderApp>['user'], password = 'temporary-one') {
  await user.type(await screen.findByLabelText('Username'), 'mara');
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('signing in', () => {
  it('leads to changing the password before anything else, the first time', async () => {
    const api = fakeApi({
      ...DATA,
      'GET /api/me': SIGNED_OUT,
      'POST /api/auth/sign-in': person({ mustChangePassword: true }),
      'POST /api/me/password': NO_CONTENT,
    });
    const { user } = renderApp('/programs');
    await signIn(user);

    expect(await screen.findByRole('heading', { name: 'Choose your password' })).toBeVisible();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(api.count('GET /api/programs')).toBe(0);

    await user.type(screen.getByLabelText('Temporary password'), 'temporary-one');
    await user.type(screen.getByLabelText('New password'), 'my own long password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByRole('navigation')).toBeVisible();
    expect(api.lastBody('POST /api/me/password')).toEqual({
      current: 'temporary-one',
      next: 'my own long password',
    });
  });

  it('says clearly that username or password is wrong, and keeps what was typed', async () => {
    fakeApi({ 'GET /api/me': SIGNED_OUT, 'POST /api/auth/sign-in': failure(401, 'wrong_credentials') });
    const { user } = renderApp();
    await signIn(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('The username or password is wrong.');
    expect(screen.getByLabelText('Username')).toHaveValue('mara');
    expect(screen.getByLabelText('Password')).toHaveValue('temporary-one');
  });

  it('says how long to wait after too many tries', async () => {
    fakeApi({
      'GET /api/me': SIGNED_OUT,
      'POST /api/auth/sign-in': failure(429, 'rate_limited', { retryAfterSeconds: 540 }),
    });
    const { user } = renderApp();
    await signIn(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries. Try again in 9 minutes.');
  });

  it('says that there is no connection, and works when tried again', async () => {
    const api = fakeApi({ ...DATA, 'GET /api/me': SIGNED_OUT, 'POST /api/auth/sign-in': OFFLINE });
    const { user } = renderApp();
    await signIn(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    api.set({ 'POST /api/auth/sign-in': person() });
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('navigation')).toBeVisible();
  });

  it('asks for both before asking the API', async () => {
    const api = fakeApi({ 'GET /api/me': SIGNED_OUT });
    const { user } = renderApp();
    await user.click(await signInHeading());
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription('Enter your username.');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password.');
    expect(api.count('POST /api/auth/sign-in')).toBe(0);
  });

  it('can show the password while typing it', async () => {
    fakeApi({ 'GET /api/me': SIGNED_OUT });
    const { user } = renderApp();
    const password = await screen.findByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
  });
});

describe('opening the app', () => {
  it('offers to try again when there is no connection', async () => {
    const api = fakeApi({ ...DATA, 'GET /api/me': OFFLINE });
    const { user } = renderApp();
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    api.set({ 'GET /api/me': person() });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('navigation')).toBeVisible();
  });

  it('does not wait for the browser to believe it is online', async () => {
    onlineManager.setOnline(false);
    onTestFinished(() => onlineManager.setOnline(true));
    fakeApi({ 'GET /api/me': OFFLINE });
    renderApp();
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  });
});

describe('a sign-in that ended', () => {
  it('returns to signing in from anywhere, and forgets what was loaded', async () => {
    const api = fakeApi({ ...DATA, 'GET /api/me': person(), 'GET /api/programs': { programs: [program()] } });
    const { client, user, path } = renderApp();
    await screen.findByRole('heading', { name: 'Push' });

    api.set({ 'POST /api/workouts': SIGNED_OUT });
    await user.click(screen.getByRole('button', { name: 'One-off workout' }));

    await signInHeading();
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([queryKeys.me]);
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(api.calls.at(-1)?.route).toBe('POST /api/workouts');
    expect(path()).toBe('/');
  });

  it('stays where it was for the same person', async () => {
    const api = fakeApi({ ...DATA, 'GET /api/me': person(), 'GET /api/admin/people': SIGNED_OUT });
    const { user, client, path } = renderApp('/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    api.set({ 'GET /api/me': SIGNED_OUT, 'POST /api/auth/sign-in': person() });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await signIn(user);
    await screen.findByRole('heading', { name: 'Settings' });
    expect(path()).toBe('/settings');
  });

  it('starts at Home for someone else', async () => {
    const api = fakeApi({ ...DATA, 'GET /api/me': person() });
    const { user, client, path } = renderApp('/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    api.set({ 'GET /api/me': SIGNED_OUT, 'POST /api/auth/sign-in': person({ id: 'p-ivo', username: 'ivo' }) });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await signIn(user);
    await screen.findByRole('navigation');
    await waitFor(() => expect(path()).toBe('/'));
  });
});

describe('changing the password', () => {
  const save = async (user: ReturnType<typeof renderApp>['user'], next: string) => {
    await user.type(await screen.findByLabelText('Current password'), 'the old password');
    await user.type(screen.getByLabelText('New password'), next);
    await user.click(screen.getByRole('button', { name: 'Save password' }));
  };

  it('is asked for wherever the API says so', async () => {
    fakeApi({ ...DATA, 'GET /api/me': person(), 'GET /api/programs': failure(403, 'password_change_required') });
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Choose your password' })).toBeVisible();
  });

  it('leaves someone who must change it a way out', async () => {
    fakeApi({ 'GET /api/me': person({ mustChangePassword: true }), 'POST /api/auth/sign-out': NO_CONTENT });
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await signInHeading()).toBeVisible();
  });

  it('works from Settings, and says so', async () => {
    fakeApi({ ...DATA, 'GET /api/me': person(), 'POST /api/me/password': NO_CONTENT });
    const { user, path, router } = renderApp('/settings/password');
    await save(user, 'a new long password');
    expect(await screen.findByRole('status')).toHaveTextContent('Your password is changed.');
    expect(path()).toBe('/settings');
    // Nothing is left in the address that would say it again after a reload.
    await waitFor(() => expect(router.state.location.state).toBeNull());
    expect(screen.getByRole('status')).toBeVisible();
  });

  it('says that the current password is wrong, without signing out', async () => {
    fakeApi({ ...DATA, 'GET /api/me': person(), 'POST /api/me/password': failure(403, 'wrong_credentials') });
    const { user } = renderApp('/settings/password');
    await save(user, 'a new long password');
    expect(await screen.findByRole('alert')).toHaveTextContent('The current password is wrong.');
    expect(screen.getByLabelText('Current password')).toBeVisible();
  });

  it.each([
    ['too short', 'Use at least 10 characters.'],
    ['x'.repeat(201), 'Use at most 200 characters.'],
    ['the old password', 'Choose a password that differs from the current one.'],
  ])('refuses "%.20s" before asking the API', async (next, text) => {
    const api = fakeApi({ ...DATA, 'GET /api/me': person() });
    const { user } = renderApp('/settings/password');
    await save(user, next);
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(text);
    expect(api.count('POST /api/me/password')).toBe(0);
  });

  it('says that it may have changed when the answer is lost', async () => {
    fakeApi({ ...DATA, 'GET /api/me': person(), 'POST /api/me/password': OFFLINE });
    const { user } = renderApp('/settings/password');
    await save(user, 'a new long password');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('may already have changed');
    expect(alert).toHaveTextContent('try the new one');
  });

  it('keeps what is wrong with one field while the other is corrected', async () => {
    fakeApi({ ...DATA, 'GET /api/me': person() });
    const { user } = renderApp('/settings/password');
    await user.click(await screen.findByRole('button', { name: 'Save password' }));
    await user.type(screen.getByLabelText('Current password'), 'x');
    expect(screen.getByLabelText('Current password')).not.toBeInvalid();
    expect(screen.getByLabelText('New password')).toBeInvalid();
  });

  it('goes on when the password was changed but the answer was lost', async () => {
    const api = fakeApi({
      ...DATA,
      'GET /api/me': person({ mustChangePassword: true }),
      'POST /api/me/password': () => {
        api.set({ 'GET /api/me': person() });
        return OFFLINE;
      },
    });
    const { user } = renderApp();
    await user.type(await screen.findByLabelText('Temporary password'), 'temporary-one');
    await user.type(screen.getByLabelText('New password'), 'my own long password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('navigation')).toBeVisible();
  });
});
