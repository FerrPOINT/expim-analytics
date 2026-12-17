import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { initializeDatabase, openDatabase } from './connection.ts';

if (process.env.NODE_ENV === 'production' && (!process.env.DATABASE_PATH || !isAbsolute(process.env.DATABASE_PATH)))
  throw new Error('Production requires an absolute DATABASE_PATH');
const path = resolve(process.env.DATABASE_PATH ?? 'data/expim.sqlite');
mkdirSync(dirname(path), { recursive: true });
const db = openDatabase(path);
try {
  initializeDatabase(db);
} finally { db.close(); }
