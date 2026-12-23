import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import type { Person } from '@topgym/shared';
import { ApiError, hasCode, queryKeys } from './api';
import { changeSignIn, duringSignIn } from './signInScope';

/**
 * Someone signed in, or with null nobody is any more. Answers still on their way are ignored from
 * here on. The gate then shows what fits, after forgetting what was loaded.
 */
export function changePerson(client: QueryClient, person: Person | null): void {
  changeSignIn();
  void client.cancelQueries({ queryKey: queryKeys.me });
  client.setQueryData(queryKeys.me, person);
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
    // Already signed out: signing in may be on its way, and must not be ignored.
    if (client.getQueryData(queryKeys.me) !== null) changePerson(client, null);
  } else if (hasCode(error, 'password_change_required')) {
    client.setQueryData<Person | null>(queryKeys.me, (me) => me && { ...me, mustChangePassword: true });
  }
}

/**
 * Someone else can sign in in another tab; then `/api/me` answers with them. That counts only once
 * the answer is stored: one that was replaced by a later request changes nothing.
 */
function noticeOthers(client: QueryClient): void {
  let lastId: string | undefined;
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (event.query.queryKey[0] !== queryKeys.me[0]) return;
    const id = (event.query.state.data as Person | null)?.id;
    if (lastId && id && id !== lastId) changeSignIn();
    lastId = id;
  });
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
  noticeOthers(client);
  // A callback that waits for one of these stops there, too, when the sign-in ends meanwhile.
  for (const name of ['query', 'fetchQuery', 'refetchQueries', 'invalidateQueries'] as const) {
    const original = client[name].bind(client) as (...args: unknown[]) => Promise<unknown>;
    Object.assign(client, { [name]: (...args: unknown[]) => duringSignIn(original(...args)) });
  }
  return client;
}
