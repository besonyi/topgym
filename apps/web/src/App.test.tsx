import { screen } from '@testing-library/react';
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
