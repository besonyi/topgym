import type { ErrorBody, ErrorCode } from '@topgym/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    public readonly extra: { retryAfterSeconds?: number } = {},
  ) {
    super(code);
  }
}

/**
 * A failed query carries the values it was sent with, hashes among them, in its message and
 * properties. Only the statement and the database's own complaint may be logged.
 */
export function loggable(error: unknown): object {
  if (!(error instanceof DrizzleQueryError)) return { err: error };
  const cause = error.cause as (Error & { code?: string; constraint_name?: string }) | undefined;
  return { query: error.query, reason: cause?.message, code: cause?.code, constraint: cause?.constraint_name };
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ error: 'not_found' } satisfies ErrorBody);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send({ error: error.code, ...error.extra } satisfies ErrorBody);
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (error instanceof ZodError || (status && status >= 400 && status < 500)) {
      return reply.status(status ?? 400).send({ error: 'validation' } satisfies ErrorBody);
    }
    request.log.error(loggable(error), 'request failed');
    return reply.status(500).send({ error: 'internal' } satisfies ErrorBody);
  });
}
