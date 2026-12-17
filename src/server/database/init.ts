import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { initializeDatabase, openDatabase } from './connection.ts';
import { seed } from './seed.ts';

const path = resolve(process.env.DATABASE_PATH ?? 'data/expim.sqlite');
mkdirSync(dirname(path), { recursive: true });
const db = openDatabase(path);
try {
  initializeDatabase(db, seed);
} finally { db.close(); }
