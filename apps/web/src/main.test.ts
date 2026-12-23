import { act } from '@testing-library/react';
import { fakeApi, failure } from './test/fakeApi';

it('starts without making code from text, which the security policy on the server forbids', async () => {
  const made: unknown[][] = [];
  const RealFunction = Function;
  vi.stubGlobal(
    'Function',
    new Proxy(RealFunction, {
      construct: (target, args) => {
        made.push(args);
        return Reflect.construct(target, args);
      },
    }),
  );
  fakeApi({ 'GET /api/me': failure(401, 'unauthenticated') });
  document.body.innerHTML = '<div id="root"></div>';

  await act(() => import('./main'));

  expect(await vi.waitFor(() => document.querySelector('input[name="username"]')!)).toBeInTheDocument();
  expect(made).toEqual([]);
});
