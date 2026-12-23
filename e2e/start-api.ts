import { hashPassword } from '../apps/api/src/auth/passwords';
import { createDb } from '../apps/api/src/db/client';
import { migrateDatabase } from '../apps/api/src/db/migrate-run';
import { people } from '../apps/api/src/db/schema';
import { ADMIN, DATABASE, DATABASE_URL, MAINTENANCE_URL } from './own-servers';

/** Starts the API on a new database with one admin. The database stays afterwards, to look into. */
const maintenance = createDb(MAINTENANCE_URL);
try {
  await maintenance.db.execute(`drop database if exists ${DATABASE} with (force)`);
  await maintenance.db.execute(`create database ${DATABASE}`);
} catch (error) {
  console.error('No database server for the tests. Start it with `pnpm db:up`.');
  throw error;
} finally {
  await maintenance.close();
}
await migrateDatabase(DATABASE_URL);
const { db, close } = createDb(DATABASE_URL);
await db
  .insert(people)
  .values({ username: ADMIN.username, passwordHash: await hashPassword(ADMIN.password), isAdmin: true });
await close();

await import('../apps/api/src/server');
