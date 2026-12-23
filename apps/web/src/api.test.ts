import { api, ApiError, NetworkError } from './api';
import { failure, fakeApi, NO_CONTENT, OFFLINE } from './test/fakeApi';

const failing = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error);

describe('api', () => {
  it('returns the answer', async () => {
    fakeApi({ 'GET /api/health': { ok: true } });
    expect(await api('GET', '/api/health')).toEqual({ ok: true });
  });

  it('sends a body as JSON', async () => {
    const fetch = vi.fn(async (_path: string, _init: RequestInit) => Response.json({}));
    vi.stubGlobal('fetch', fetch);
    await api('POST', '/api/workouts', { programId: 'x' });
    const init = fetch.mock.calls[0][1];
    expect(init.body).toBe('{"programId":"x"}');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('sends no content type without a body, which the API would refuse', async () => {
    const fetch = vi.fn(async (_path: string, _init: RequestInit) => Response.json({}));
    vi.stubGlobal('fetch', fetch);
    await api('POST', '/api/workouts/1/finish');
    const init = fetch.mock.calls[0][1];
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has('content-type')).toBe(false);
  });

  it('returns null and an answer without a body as they are', async () => {
    fakeApi({ 'GET /api/workouts/current': null, 'POST /api/auth/sign-out': NO_CONTENT });
    expect(await api('GET', '/api/workouts/current')).toBeNull();
    expect(await api('POST', '/api/auth/sign-out')).toBeUndefined();
  });

  it('throws an ApiError with status, code and wait', async () => {
    fakeApi({ 'POST /api/auth/sign-in': failure(429, 'rate_limited', { retryAfterSeconds: 540 }) });
    const error = await failing(api('POST', '/api/auth/sign-in', {}));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, code: 'rate_limited', retryAfterSeconds: 540 });
  });

  // The API is down, or went down with the request: what was asked may have been done.
  it.each([502, 503, 504])('takes a %i of the server in between for no answer', async (status) => {
    vi.stubGlobal('fetch', async () => new Response('<h1>Bad gateway</h1>', { status }));
    expect(await failing(api('GET', '/api/me'))).toBeInstanceOf(NetworkError);
  });

  it('takes any other error page of the server in between for an internal error', async () => {
    vi.stubGlobal('fetch', async () => new Response('<h1>Oops</h1>', { status: 500 }));
    expect(await failing(api('GET', '/api/me'))).toMatchObject({ status: 500, code: 'internal' });
  });

  it('throws a NetworkError when the API cannot be reached', async () => {
    fakeApi({ 'GET /api/me': OFFLINE });
    expect(await failing(api('GET', '/api/me'))).toBeInstanceOf(NetworkError);
  });

  it('throws a NetworkError when the connection drops in the middle of the answer', async () => {
    const body = new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) });
    vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }));
    expect(await failing(api('GET', '/api/me'))).toBeInstanceOf(NetworkError);
  });

  it('gives up on a connection that never answers', async () => {
    vi.stubGlobal(
      'fetch',
      (_path: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason));
        }),
    );
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    const waiting = failing(api('GET', '/api/me'));
    limit.abort(new DOMException('Too late', 'TimeoutError'));
    expect(await waiting).toBeInstanceOf(NetworkError);
    expect(timeout).toHaveBeenCalledWith(15_000);
    timeout.mockRestore();
  });
});
