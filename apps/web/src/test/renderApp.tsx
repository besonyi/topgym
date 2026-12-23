import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { App, routes } from '../App';
import { createQueryClient } from '../queryClient';

/** The whole app at a path, against a `fakeApi`. */
export function renderApp(path = '/') {
  const client = createQueryClient({ retryDelay: 0 });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App client={client} router={router} />);
  return { user: userEvent.setup(), client, router, path: () => router.state.location.pathname };
}
