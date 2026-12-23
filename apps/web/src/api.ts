import {
  WORKOUTS_PER_PAGE,
  type ErrorBody,
  type ErrorCode,
  type ExerciseHistory,
  type ExerciseList,
  type FinishSummary,
  type PeopleList,
  type Person,
  type ProgramList,
  type ProgramView,
  type WorkoutList,
  type WorkoutView,
} from '@topgym/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { duringSignIn } from './signInScope';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** The API answered with an error. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
  }
}

/** The API gave no answer: no connection, one too slow to use, or the API is down. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super('No answer from the API', { cause });
  }
}

/** Whether the API answered with one of these codes. */
export const hasCode = (error: unknown, ...codes: ErrorCode[]): boolean =>
  error instanceof ApiError && codes.includes(error.code);

/** A gym's Wi-Fi can hold a request forever; after this the person gets to try again. */
const TIMEOUT_MS = 15_000;

/** What the server in between answers when it got nothing from the API, or the API is stopping. */
const NO_ANSWER = new Set([502, 503, 504]);

interface ApiOptions {
  /** Give the answer even if the sign-in has ended since. Only for one that cannot be had again. */
  keep?: boolean;
}

/**
 * Asks the API. After a NetworkError a change may have been made all the same; only the answer is
 * missing. When the sign-in ends before the answer is there, the promise never settles.
 */
export const api = <T>(method: Method, path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
  duringSignIn(request<T>(method, path, body), options);

async function request<T>(method: Method, path: string, body: unknown): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Without a body no content type either: the API refuses empty JSON.
      ...(body !== undefined && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    text = await response.text();
  } catch (error) {
    throw new NetworkError(error);
  }
  if (NO_ANSWER.has(response.status)) throw new NetworkError();
  if (response.ok) return (text ? JSON.parse(text) : undefined) as T;
  const { error, retryAfterSeconds } = errorBody(text);
  throw new ApiError(response.status, error, retryAfterSeconds);
}

/** The server in between can answer with a page of its own. */
function errorBody(text: string): ErrorBody {
  try {
    const body = JSON.parse(text) as Partial<ErrorBody> | null;
    if (typeof body?.error === 'string') return body as ErrorBody;
  } catch {
    // Not from the API.
  }
  return { error: 'internal' };
}

/** Each key starts with the one that covers it, so invalidating `workouts` reaches every workout. */
export const queryKeys = {
  me: ['me'],
  people: ['people'],
  exercises: ['exercises'],
  exerciseHistory: (id: string) => ['workouts', 'exercise', id],
  programs: ['programs'],
  program: (id: string) => ['programs', id],
  workouts: ['workouts'],
  currentWorkout: ['workouts', 'current'],
  workout: (id: string) => ['workouts', 'one', id],
  finishSummary: (id: string) => ['workouts', 'summary', id],
  finishedWorkouts: ['workouts', 'finished'],
} as const;

/** What screens read, for `useQuery(queries.programs)` and the like. */
export const queries = {
  /** Null when nobody is signed in. */
  me: queryOptions({
    queryKey: queryKeys.me,
    queryFn: (): Promise<Person | null> => api<Person>('GET', '/api/me'),
  }),
  people: queryOptions({
    queryKey: queryKeys.people,
    queryFn: async () => (await api<PeopleList>('GET', '/api/admin/people')).people,
  }),
  exercises: queryOptions({
    queryKey: queryKeys.exercises,
    queryFn: async () => (await api<ExerciseList>('GET', '/api/exercises')).exercises,
    // The list changes only with a new version of the app.
    staleTime: 60 * 60 * 1000,
  }),
  exerciseHistory: (id: string) =>
    queryOptions({
      queryKey: queryKeys.exerciseHistory(id),
      queryFn: async () => (await api<ExerciseHistory>('GET', `/api/exercises/${id}/history`)).entries,
    }),
  programs: queryOptions({
    queryKey: queryKeys.programs,
    queryFn: async () => (await api<ProgramList>('GET', '/api/programs')).programs,
  }),
  program: (id: string) =>
    queryOptions({
      queryKey: queryKeys.program(id),
      queryFn: () => api<ProgramView>('GET', `/api/programs/${id}`),
    }),
  /** Null when no workout is in progress. */
  currentWorkout: queryOptions({
    queryKey: queryKeys.currentWorkout,
    queryFn: () => api<WorkoutView | null>('GET', '/api/workouts/current'),
  }),
  workout: (id: string) =>
    queryOptions({
      queryKey: queryKeys.workout(id),
      queryFn: () => api<WorkoutView>('GET', `/api/workouts/${id}`),
    }),
  /**
   * What finishing a workout did to its targets, with the corrections since. Only for one that is
   * finished: asking for that of a workout in progress finishes it.
   */
  finishSummary: (id: string) =>
    queryOptions({
      queryKey: queryKeys.finishSummary(id),
      queryFn: () => api<FinishSummary>('POST', `/api/workouts/${id}/finish`),
    }),
  /** Newest first, a page at a time. */
  finishedWorkouts: infiniteQueryOptions({
    queryKey: queryKeys.finishedWorkouts,
    queryFn: ({ pageParam }) => finishedWorkouts(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) =>
      page.length < WORKOUTS_PER_PAGE ? undefined : (page.at(-1)!.finishedAt ?? undefined),
  }),
};

/** A page of finished workouts, newest first; `before` is the `finishedAt` of the last one shown. */
const finishedWorkouts = async (before?: string) =>
  (await api<WorkoutList>('GET', `/api/workouts${before ? `?before=${encodeURIComponent(before)}` : ''}`)).workouts;
