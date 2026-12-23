import { act } from '@testing-library/react';
import type { ErrorBody, ErrorCode } from '@topgym/shared';

class Failure {
  constructor(
    readonly status: number,
    readonly body: ErrorBody,
  ) {}
}

/** An answer with an error, as the API gives it. */
export const failure = (status: number, error: ErrorCode, more: Omit<ErrorBody, 'error'> = {}) =>
  new Failure(status, { error, ...more });

export const SIGNED_OUT = failure(401, 'unauthenticated');

/** The request never reaches the API. */
export const OFFLINE = Symbol('offline');

/** No body, as after signing out. */
export const NO_CONTENT = Symbol('no content');

/** What to answer: a failure, one of the symbols, or the body of a 200; or a function giving one. */
type Answer = unknown;
type Routes = Record<string, Answer | ((body: unknown, route: string) => Answer)>;

/** The key a request is answered by: its own, or one with a `*` for one part of the path. */
const keyOf = (routes: Routes, route: string): string | undefined => {
  if (route in routes) return route;
  const parts = route.split('/');
  return Object.keys(routes).find((key) => {
    const asked = key.split('/');
    return key.includes('*') && asked.length === parts.length && asked.every((part, at) => part === '*' || part === parts[at]);
  });
};

export interface FakeApi {
  /** Every request so far, like `POST /api/auth/sign-in`, with its body. */
  calls: { route: string; body: unknown }[];
  /** How often a route was asked. */
  count(route: string): number;
  /** The body of the latest request to a route. */
  lastBody(route: string): unknown;
  /** Changes what routes answer from now on. */
  set(routes: Routes): void;
}

/** An answer that comes only when the test says so. */
export function lateAnswer() {
  let resolve: (answer: unknown) => void;
  const promise = new Promise((settle) => (resolve = settle));
  return { route: () => promise, arrive: (answer: unknown) => act(async () => resolve(answer)) };
}

/** Replaces `fetch`. Routes are written `GET /api/me`, or `GET /api/programs/*` for any id; one that is not given fails the request loudly. */
export function fakeApi(initial: Routes): FakeApi {
  const routes: Routes = { ...initial };
  const calls: FakeApi['calls'] = [];

  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${path}`;
    const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ route, body });
    const key = keyOf(routes, route);
    if (key === undefined) {
      console.error(`The test gives no answer for ${route}`);
      return new Response('', { status: 500 });
    }
    const given = routes[key];
    const answer: unknown = await (typeof given === 'function' ? given(body, route) : given);
    if (answer === OFFLINE) throw new TypeError('Failed to fetch');
    if (answer === NO_CONTENT) return new Response(null, { status: 204 });
    if (answer instanceof Failure) return Response.json(answer.body, { status: answer.status });
    return Response.json(answer);
  });

  return {
    calls,
    count: (route) => calls.filter((call) => call.route === route).length,
    lastBody: (route) => calls.findLast((call) => call.route === route)?.body,
    set: (more) => Object.assign(routes, more),
  };
}
