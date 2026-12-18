import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
const operationRequests = readFileSync(new URL('./migrations/002-operation-requests.sql', import.meta.url), 'utf8');
const audit = readFileSync(new URL('./migrations/003-audit-and-report-indexes.sql', import.meta.url), 'utf8');
const financialHistory = readFileSync(new URL('./migrations/004-financial-history.sql', import.meta.url), 'utf8');
const corrections = readFileSync(new URL('./migrations/005-operation-corrections.sql', import.meta.url), 'utf8');
const returns = readFileSync(new URL('./migrations/006-returns.sql', import.meta.url), 'utf8');
const imports = readFileSync(new URL('./migrations/007-marketplace-import.sql', import.meta.url), 'utf8');
export const schemaVersion = 7;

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
export function initializeDatabase(db: DatabaseSync, initializeData?: (db: DatabaseSync) => void) {
  const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
  if (version === schemaVersion) return false;
  if (version >= 1 && version < schemaVersion) {
    transaction(db, () => {
      if (version === 1) db.exec(operationRequests);
      if (version < 3) db.exec(audit);
      if (version < 4) db.exec(financialHistory);
      if (version < 5) db.exec(corrections);
      if (version < 6) db.exec(returns);
      db.exec(imports);
      db.exec('PRAGMA user_version = 7');
    });
    return false;
  }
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
    db.exec(operationRequests);
    db.exec(audit);
    db.exec(financialHistory);
    db.exec(corrections);
    db.exec(returns);
    db.exec(imports);
    db.exec('PRAGMA user_version = 7');
    if (!tables.length) initializeData?.(db);
  });
  return tables.length === 0;
}

export function openDatabase(path: string) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  return db;
}
