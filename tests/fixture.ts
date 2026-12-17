import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
export function fixture() {
  const db = openDatabase(':memory:');
  initializeDatabase(db);
  seed(db);
  return db;
}
