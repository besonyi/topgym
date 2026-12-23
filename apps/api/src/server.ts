import { buildApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { migrateDatabase } from './db/migrate-run';
import { seedExercises } from './exercises/seed';

const config = loadConfig();
await migrateDatabase(config.databaseUrl);
const { db, close } = createDb(config.databaseUrl);
await seedExercises(db);

const app = buildApp({ db, clock: systemClock, config, logger: true });
// After the last request, which may still need the database.
app.addHook('onClose', close);

let isStopping = false;
/** Takes no new requests and finishes those in progress; the process then ends by itself. */
async function stop(signal: NodeJS.Signals): Promise<void> {
  if (isStopping) return;
  isStopping = true;
  app.log.info(`${signal}: stopping`);
  try {
    await app.close();
  } catch (error) {
    app.log.error(error, 'stopping failed');
    process.exit(1);
  }
}
// The proxy keeps its connections open, and one that just got its answer would hold up the end.
app.addHook('onSend', async (_request, reply) => {
  if (isStopping) reply.header('connection', 'close');
});
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

await app.listen({ port: config.port, host: config.host });
