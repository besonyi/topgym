import { z } from 'zod';

export interface Config {
  databaseUrl: string;
  /** The exact origin the web app is served from; changes from any other are refused. */
  webOrigin: string;
  /** How long a sign-in lasts after it was last used, give or take a day. */
  signInDays: number;
  /** True when the API sits behind a proxy whose X-Forwarded-For can be trusted. */
  trustProxy: boolean;
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  WEB_ORIGIN: z.string().default('http://localhost:5174'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = envSchema.parse(env);
  return {
    databaseUrl: e.DATABASE_URL,
    webOrigin: e.WEB_ORIGIN,
    signInDays: 180,
    trustProxy: e.TRUST_PROXY === 'true',
  };
}
