import type { Person } from '@topgym/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { findSignIn, type FoundSignIn } from '../auth/sessions';
import { AppError } from './errors';

export const SIGN_IN_COOKIE = '__Host-topgym';

/** What a `__Host-` cookie requires: Secure, Path=/ and no Domain. */
export const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

export const cookieMaxAge = (days: number) => days * 24 * 60 * 60;

const SAFE_METHODS = new Set(['GET', 'HEAD']);

/** The only routes open to a person who still has to change their password. */
const OPEN_BEFORE_PASSWORD_CHANGE = new Set(['/api/me', '/api/me/password', '/api/auth/sign-out']);

/** The sign-in of the request's cookie; 401 without one. */
async function signInOfCookie(request: FastifyRequest): Promise<FoundSignIn> {
  const { db, clock, config } = request.server.deps;
  const token = request.cookies[SIGN_IN_COOKIE];
  const found = token ? await findSignIn({ db, clock, signInDays: config.signInDays }, token) : null;
  if (!found) throw new AppError(401, 'unauthenticated');
  if (found.extended) request.cookieToRefresh = token;
  return found;
}

/** 403 while the person's password must change, except on the routes needed to change it. */
function checkPasswordChange(request: FastifyRequest, person: Person): void {
  if (person.mustChangePassword && !OPEN_BEFORE_PASSWORD_CHANGE.has(request.routeOptions.url ?? '')) {
    throw new AppError(403, 'password_change_required');
  }
}

/** The sign-in of the request's cookie; 401 without one, 403 while its password must change. */
export async function requireSignIn(request: FastifyRequest): Promise<FoundSignIn> {
  const found = await signInOfCookie(request);
  checkPasswordChange(request, found.person);
  return found;
}

export async function requirePerson(request: FastifyRequest): Promise<Person> {
  return (await requireSignIn(request)).person;
}

/** Admin routes do not exist for anyone else. */
export async function requireAdmin(request: FastifyRequest): Promise<Person> {
  const { person } = await signInOfCookie(request);
  // Before the password check: its 403 would show anyone else that the route exists.
  if (!person.isAdmin) throw new AppError(404, 'not_found');
  checkPasswordChange(request, person);
  return person;
}

/** Cross-site guard: every request that may change something must come from the web app. */
export function registerOriginCheck(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    if (!SAFE_METHODS.has(request.method) && request.headers.origin !== app.deps.config.webOrigin) {
      throw new AppError(403, 'forbidden');
    }
  });
}

/** Keeps the browser cookie's max-age in step with the extended sign-in. */
export function registerCookieRefresh(app: FastifyInstance): void {
  app.decorateRequest('cookieToRefresh', undefined);
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.cookieToRefresh) {
      const maxAge = cookieMaxAge(app.deps.config.signInDays);
      reply.setCookie(SIGN_IN_COOKIE, request.cookieToRefresh, { ...COOKIE_OPTIONS, maxAge });
    }
    return payload;
  });
}

declare module 'fastify' {
  interface FastifyRequest {
    cookieToRefresh?: string;
  }
}
