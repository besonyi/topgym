import { screen, waitFor } from '@testing-library/react';
import { fakeApi, NO_CONTENT, OFFLINE } from '../../test/fakeApi';
import { person } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

describe('Settings', () => {
  it('has the MoveKit credit', async () => {
    fakeApi({ 'GET /api/me': person() });
    renderApp('/settings');
    const credit = await screen.findByText(/Exercise data by/);
    expect(credit).toHaveTextContent('Exercise data by MoveKit (https://movekit.com), CC BY 4.0.');
    expect(screen.getByRole('link', { name: 'https://movekit.com' })).toHaveAttribute('href', 'https://movekit.com');
  });

  it('signs out, and starts at Home next time', async () => {
    const api = fakeApi({ 'GET /api/me': person(), 'POST /api/auth/sign-out': NO_CONTENT });
    const { user, client, path } = renderApp('/settings');
    expect(await screen.findByText('Signed in as mara')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(client.getQueryCache().getAll()).toHaveLength(1);
    await waitFor(() => expect(path()).toBe('/'));
    // Home was never there in between, asking for what nobody may see now.
    expect(api.calls.at(-1)?.route).toBe('POST /api/auth/sign-out');
  });

  it('stays signed in when signing out does not reach the API', async () => {
    fakeApi({ 'GET /api/me': person(), 'POST /api/auth/sign-out': OFFLINE });
    const { user } = renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(screen.getByText('Signed in as mara')).toBeVisible();
  });
});
