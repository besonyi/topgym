import { buildApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { migrateDatabase } from './db/migrate-run';

const config = loadConfig();
await migrateDatabase(config.databaseUrl);
const { db } = createDb(config.databaseUrl);

const app = buildApp({ db, clock: systemClock, config, logger: true });
// 3001, because BonusGo's API uses 3000 on the development machine.
await app.listen({ port: Number(process.env.PORT ?? 3001), host: '0.0.0.0' });
