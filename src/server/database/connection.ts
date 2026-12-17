import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Initialization is an explicit lifecycle step. Existing prototype databases must
// match the initial schema before they can be registered as version 1.
export function initializeDatabase(db: DatabaseSync) {
  const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
  if (version === 1) return false;
  if (version !== 0) throw new Error('Unsupported database version');
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table','index') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  if (tables.length) {
    const reference = new DatabaseSync(':memory:');
    try {
      reference.exec(schema);
      const expected = reference.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table','index') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      if (JSON.stringify(tables) !== JSON.stringify(expected)) throw new Error('Existing database schema differs from version 1');
    } finally { reference.close(); }
  }
  transaction(db, () => {
    db.exec(schema);
    db.exec('PRAGMA user_version = 1');
  });
  return tables.length === 0;
}

export function openDatabase(path: string) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  return db;
}
