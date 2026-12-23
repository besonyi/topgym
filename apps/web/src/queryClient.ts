import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import type { Person } from '@topgym/shared';
import { ApiError, hasCode, queryKeys } from './api';

/** Nobody is signed in any more: the gate shows signing in, then forgets what was loaded. */
export function endSignIn(client: QueryClient): void {
  void client.cancelQueries({ queryKey: queryKeys.me });
  client.setQueryData(queryKeys.me, null);
}

/**
 * Forgets everything that was loaded for the person before, and stops what is still loading. Only
 * once their screens are gone: a screen that is still there would load it all again.
 */
export function forgetPerson(client: QueryClient): void {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== queryKeys.me[0] });
  client.getMutationCache().clear();
}

/**
 * Two answers concern the whole app, whichever request they came to: the sign-in ended, or the
 * password must be changed first. Queries and mutations pass here by themselves; only a request
 * made with `api` alone has to be passed on by hand.
 */
export function reactToError(client: QueryClient, error: unknown): void {
  if (error instanceof ApiError && error.status === 401 && error.code !== 'wrong_credentials') {
    endSignIn(client);
  } else if (hasCode(error, 'password_change_required')) {
    client.setQueryData<Person | null>(queryKeys.me, (me) => me && { ...me, mustChangePassword: true });
  }
}

export function createQueryClient({ retryDelay = 1000 } = {}): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error) => reactToError(client, error) }),
    mutationCache: new MutationCache({ onError: (error) => reactToError(client, error) }),
    defaultOptions: {
      queries: {
        // Ask even when the browser believes it is offline: a request that fails says so on
        // screen, one that waits for a connection only looks like loading.
        networkMode: 'always',
        refetchOnReconnect: true,
        retry: (failures, error) => failures < 1 && !(error instanceof ApiError && error.status < 500),
        retryDelay,
      },
      // Never sent later by itself (ADR 0001), nor kept: an answer can hold a temporary password.
      mutations: { networkMode: 'always', gcTime: 0 },
    },
  });
  return client;
}
