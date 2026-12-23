import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { registerAdminRoutes } from './admin/routes';
import { registerAuthRoutes } from './auth/routes';
import type { Clock } from './clock';
import type { Config } from './config';
import type { Db } from './db/client';
import { registerExerciseRoutes } from './exercises/routes';
import { registerHistoryRoutes } from './history/routes';
import { registerCookieRefresh, registerOriginCheck } from './http/auth';
import { registerErrorHandling } from './http/errors';
import { registerProgramRoutes } from './programs/routes';
import { registerWorkoutRoutes } from './workouts/routes';

/** No request the app takes is near this; a route that needs more can raise its own. */
const BODY_LIMIT = 64 * 1024;

export interface AppDeps {
  db: Db;
  clock: Clock;
  config: Config;
  /** Fastify logger setting; off by default so test output stays quiet. */
  logger?: FastifyServerOptions['logger'];
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: deps.config.trustProxy,
    bodyLimit: BODY_LIMIT,
  });
  registerErrorHandling(app);
  app.decorate('deps', deps);
  app.register(cookie);
  registerOriginCheck(app);
  registerCookieRefresh(app);

  app.get('/api/health', async () => ({ ok: true }));

  const signInLimits = registerAuthRoutes(app);
  registerAdminRoutes(app, signInLimits);
  registerExerciseRoutes(app);
  registerProgramRoutes(app);
  registerWorkoutRoutes(app);
  registerHistoryRoutes(app);

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}
