import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { registerAuthRoutes } from './auth/routes';
import type { Clock } from './clock';
import type { Config } from './config';
import type { Db } from './db/client';
import { registerCookieRefresh, registerOriginCheck } from './http/auth';
import { registerErrorHandling } from './http/errors';

export interface AppDeps {
  db: Db;
  clock: Clock;
  config: Config;
  /** Fastify logger setting; off by default so test output stays quiet. */
  logger?: FastifyServerOptions['logger'];
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false, trustProxy: deps.config.trustProxy });
  registerErrorHandling(app);
  app.decorate('deps', deps);
  app.register(cookie);
  registerOriginCheck(app);
  registerCookieRefresh(app);

  app.get('/api/health', async () => ({ ok: true }));

  registerAuthRoutes(app);

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}
