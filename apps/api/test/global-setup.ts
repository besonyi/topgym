import { migrateDatabase } from '../src/db/migrate-run';
import { testDatabaseUrl } from './database-url';

export default async function setup() {
  await migrateDatabase(testDatabaseUrl);
}
