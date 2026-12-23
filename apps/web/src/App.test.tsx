import { screen, waitFor } from '@testing-library/react';
import { fakeApi } from './test/fakeApi';
import { EXERCISES, person } from './test/fixtures';
import { renderApp } from './test/renderApp';

const signedIn = () =>
  fakeApi({
    'GET /api/me': person(),
    'GET /api/programs': { programs: [] },
    'GET /api/workouts/current': null,
    'GET /api/exercises': { exercises: EXERCISES },
  });

describe('the tabs', () => {
  it.each([
    ['/', 'Home'],
    ['/programs', 'Programs'],
    ['/programs/some-id', 'Programs'],
    ['/exercises/plank', 'Exercises'],
    ['/history/some-id', 'Home'],
    ['/settings', 'Settings'],
    ['/settings/password', 'Settings'],
  ])('at %s mark %s', async (path, name) => {
    signedIn();
    renderApp(path);
    const tab = await screen.findByRole('link', { current: 'page' });
    expect(tab).toHaveAccessibleName(name);
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
  });

  it('are hidden on the workout screen', async () => {
    signedIn();
    renderApp('/workout');
    expect(await screen.findByRole('heading')).toBeVisible();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('stay on a page that does not exist', async () => {
    signedIn();
    renderApp('/nowhere');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(screen.getByRole('navigation')).toBeVisible();
  });
});

describe('going to another screen', () => {
  it('moves the focus to its title', async () => {
    signedIn();
    const { user } = renderApp('/settings');
    await user.click(await screen.findByRole('link', { name: 'Change password' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Change password' })).toHaveFocus());
    await user.click(screen.getByRole('link', { name: 'Home' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Home' })).toHaveFocus());
  });

  it('has the main actions inside the main part of the page', async () => {
    signedIn();
    renderApp('/');
    const button = await screen.findByRole('button', { name: 'One-off workout' });
    expect(screen.getByRole('main')).toContainElement(button);
  });
});
