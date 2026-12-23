import { buildApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { migrateDatabase } from './db/migrate-run';
import { seedExercises } from './exercises/seed';

const config = loadConfig();
await migrateDatabase(config.databaseUrl);
const { db } = createDb(config.databaseUrl);
await seedExercises(db);

const app = buildApp({ db, clock: systemClock, config, logger: true });
// 3001, because BonusGo's API uses 3000 on the development machine.
// Only this machine unless told otherwise; a container has to set HOST=0.0.0.0.
await app.listen({ port: Number(process.env.PORT ?? 3001), host: process.env.HOST || '127.0.0.1' });
