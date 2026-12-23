import { z } from 'zod';

export interface Config {
  databaseUrl: string;
  /** The exact origin the web app is served from; changes from any other are refused. */
  webOrigin: string;
  /** How long a sign-in lasts after it was last used, give or take a day. */
  signInDays: number;
  /** True when the API sits behind a proxy whose X-Forwarded-For can be trusted. */
  trustProxy: boolean;
  /** The address the API listens on. */
  host: string;
  port: number;
}

/** A browser sends an origin in one form only, so any other here would refuse every change. */
const isOrigin = (text: string) => URL.canParse(text) && new URL(text).origin === text;

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  WEB_ORIGIN: z
    .string()
    .refine(isOrigin, 'Has to be like https://example.com:8446: in lower case, without a path or a final slash')
    .default('http://localhost:5174'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  // Only this machine unless told otherwise, also when it is empty; a container has to set 0.0.0.0.
  HOST: z.string().transform((host) => host || '127.0.0.1').default('127.0.0.1'),
  // 3001, because BonusGo's API uses 3000 on the development machine.
  PORT: z
    .string()
    .regex(/^\d+$/, 'Has to be a number')
    .transform(Number)
    .pipe(z.number().min(1).max(65535))
    .default(3001),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = envSchema.parse(env);
  return {
    databaseUrl: e.DATABASE_URL,
    webOrigin: e.WEB_ORIGIN,
    signInDays: 180,
    trustProxy: e.TRUST_PROXY === 'true',
    host: e.HOST,
    port: e.PORT,
  };
}
