import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { queryKeys } from '../../api';
import { failure, fakeApi, NO_CONTENT, SIGNED_OUT } from '../../test/fakeApi';
import { person } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const MARA = { id: 'p-mara', username: 'mara', disabled: false, mustChangePassword: false };
const IVO = { id: 'p-ivo', username: 'ivo', disabled: false, mustChangePassword: true };
const TEMPORARY = 'kT4mWq8ZbN2xHd7R';

const people = (more: Record<string, unknown> = {}) =>
  fakeApi({
    'GET /api/me': person({ isAdmin: true }),
    'GET /api/admin/people': { people: [IVO, MARA] },
    ...more,
  });

describe('People', () => {
  it('is only for the admin', async () => {
    const api = people({ 'GET /api/me': person() });
    renderApp('/people');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(api.count('GET /api/admin/people')).toBe(0);
  });

  it('is offered in Settings to the admin only', async () => {
    people();
    const { user, path } = renderApp('/settings');
    await user.click(await screen.findByRole('link', { name: 'People' }));
    expect(path()).toBe('/people');
  });

  it('is not offered to anyone else', async () => {
    people({ 'GET /api/me': person() });
    renderApp('/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    expect(screen.queryByRole('link', { name: 'People' })).not.toBeInTheDocument();
  });

  it('lists everyone with their state', async () => {
    people({ 'GET /api/admin/people': { people: [IVO, MARA, { ...IVO, id: 'x', username: 'dan', disabled: true }] } });
    renderApp('/people');
    expect(await screen.findByRole('button', { name: /ivo/ })).toHaveTextContent('Has not chosen a password yet');
    expect(screen.getByRole('button', { name: /mara/ })).toHaveTextContent('You');
    expect(screen.getByRole('button', { name: /dan/ })).toHaveTextContent('Account is off');
  });

  it('adds someone and shows the temporary password once', async () => {
    const api = people({ 'POST /api/admin/people': { temporaryPassword: TEMPORARY } });
    const { user, client } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: 'Add a person' }));
    await user.type(screen.getByLabelText('Username'), 'Elena');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    const sheet = await screen.findByRole('dialog', { name: 'Temporary password for elena' });
    expect(within(sheet).getByText(TEMPORARY)).toBeVisible();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    // Neither Escape nor a tap beside it loses the password.
    fireEvent(sheet, new Event('cancel', { cancelable: true }));
    fireEvent.click(sheet);
    expect(within(sheet).getByText(TEMPORARY)).toBeVisible();
    expect(api.lastBody('POST /api/admin/people')).toEqual({ username: 'elena' });

    api.set({ 'GET /api/admin/people': { people: [{ ...IVO, id: 'p-elena', username: 'elena' }, IVO, MARA] } });
    await user.click(within(sheet).getByRole('button', { name: 'I have saved it' }));
    expect(screen.queryByText(TEMPORARY)).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /elena/ })).toBeVisible();
    const kept = JSON.stringify(client.getMutationCache().getAll().map((mutation) => mutation.state.data ?? null));
    expect(kept).not.toContain(TEMPORARY);
  });

  it('copies the temporary password', async () => {
    people({ 'POST /api/admin/people/p-ivo/reset-password': { temporaryPassword: TEMPORARY } });
    const { user } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: /ivo/ }));
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    await user.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe(TEMPORARY);
  });

  it('refuses a username the API would refuse, and says when one is taken', async () => {
    const api = people({ 'POST /api/admin/people': failure(409, 'username_taken') });
    const { user } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: 'Add a person' }));
    const username = screen.getByLabelText('Username');
    await user.type(username, 'a b');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(username).toHaveAccessibleDescription(/3 to 30/);
    expect(username).toBeInvalid();
    expect(api.count('POST /api/admin/people')).toBe(0);

    await user.clear(username);
    await user.type(username, 'ivo');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This username is taken.');
  });

  it("shows the admin's own new password before returning to signing in", async () => {
    const api = people({
      'POST /api/admin/people/p-mara/reset-password': () => {
        api.set({ 'GET /api/me': SIGNED_OUT, 'GET /api/admin/people': SIGNED_OUT });
        return { temporaryPassword: TEMPORARY };
      },
    });
    const { user, client } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: /mara/ }));
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText(TEMPORARY)).toBeVisible();

    // Coming back to the app asks the API again, which ends the sign-in on this phone.
    await client.invalidateQueries({ queryKey: queryKeys.me });
    await waitFor(() => expect(client.getQueryData(queryKeys.me)).toBeNull());
    expect(screen.getByText(TEMPORARY)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'I have saved it' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(screen.queryByText(TEMPORARY)).not.toBeInTheDocument();
  });

  it('returns to signing in as soon as the own new password is saved', async () => {
    const api = people({
      'POST /api/admin/people/p-mara/reset-password': () => {
        api.set({ 'GET /api/me': SIGNED_OUT, 'GET /api/admin/people': SIGNED_OUT });
        return { temporaryPassword: TEMPORARY };
      },
    });
    const { user } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: /mara/ }));
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    await user.click(await screen.findByRole('button', { name: 'I have saved it' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  it('turns an account off and on again', async () => {
    const api = people({
      'PATCH /api/admin/people/p-ivo': (body: unknown) => {
        const { disabled } = body as { disabled: boolean };
        api.set({ 'GET /api/admin/people': { people: [{ ...IVO, disabled }, MARA] } });
        return NO_CONTENT;
      },
    });
    const { user } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: /ivo/ }));
    await user.click(screen.getByRole('button', { name: 'Turn off account' }));
    expect(await screen.findByText('Account is off')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /ivo/ }));
    await user.click(screen.getByRole('button', { name: 'Turn on account' }));
    await waitFor(() => expect(screen.queryByText('Account is off')).not.toBeInTheDocument());
    expect(api.lastBody('PATCH /api/admin/people/p-ivo')).toEqual({ disabled: false });
  });

  it('does not offer the admin to turn off their own account', async () => {
    people();
    const { user } = renderApp('/people');
    await user.click(await screen.findByRole('button', { name: /mara/ }));
    expect(screen.getByRole('dialog', { name: 'mara' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Turn off account' })).not.toBeInTheDocument();
  });
});
