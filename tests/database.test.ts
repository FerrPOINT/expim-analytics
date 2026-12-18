import { afterEach, expect, test, vi } from 'vitest';
import { initializeDatabase, openDatabase, schemaVersion, transaction } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { DemoSessions } from '../src/server/demo.ts';

afterEach(() => vi.useRealTimers());

test('registers an existing matching schema and preserves its data', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db);
    seed(db);
    seed(db);
    db.exec('DROP TABLE source_report_checks; DROP TABLE source_reconciliations; DROP TABLE source_versions; DROP TABLE source_records; DROP TABLE return_allocations; DROP TABLE returns; DROP TABLE operation_corrections; DROP TABLE fifo_revisions; DROP TABLE period_closures; DROP TABLE mapping_revisions; DROP INDEX sales_report_date; DROP INDEX receipts_report_date; DROP TABLE audit_events; DROP TABLE operation_requests; PRAGMA user_version = 0');
    expect(initializeDatabase(db)).toBe(false);
    expect(db.prepare('SELECT COUNT(*) AS n FROM products').get()!.n).toBe(2);
    expect(db.prepare('PRAGMA foreign_keys').get()!.foreign_keys).toBe(1);
  } finally { db.close(); }
});

test('refuses unknown versions and incompatible schemas without modifying them', () => {
  const db = openDatabase(':memory:');
  try {
    db.exec('PRAGMA user_version = 9');
    expect(() => initializeDatabase(db)).toThrow('Unsupported database version');
    db.exec('PRAGMA user_version = 0; CREATE TABLE existing (id INTEGER PRIMARY KEY)');
    expect(() => initializeDatabase(db)).toThrow('Existing database schema differs');
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='existing'").get()).toBeTruthy();
    expect(db.prepare('PRAGMA user_version').get()!.user_version).toBe(0);
  } finally { db.close(); }
});

test('rolls back failed transactions', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db);
    expect(() => transaction(db, () => {
      db.exec("INSERT INTO products VALUES (1,'SKU','Товар')");
      throw new Error('failure');
    })).toThrow('failure');
    expect(db.prepare('SELECT COUNT(*) AS n FROM products').get()!.n).toBe(0);
  } finally { db.close(); }
});

test('migrates version 1 without changing existing operations', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db);
    seed(db);
    db.exec('DROP TABLE source_report_checks; DROP TABLE source_reconciliations; DROP TABLE source_versions; DROP TABLE source_records; DROP TABLE return_allocations; DROP TABLE returns; DROP TABLE operation_corrections; DROP TABLE fifo_revisions; DROP TABLE period_closures; DROP TABLE mapping_revisions; DROP INDEX sales_report_date; DROP INDEX receipts_report_date; DROP TABLE audit_events; DROP TABLE operation_requests; PRAGMA user_version = 1');
    expect(initializeDatabase(db)).toBe(false);
    expect(db.prepare('PRAGMA user_version').get()!.user_version).toBe(schemaVersion);
    expect(db.prepare('SELECT COUNT(*) AS n FROM sales').get()!.n).toBe(3);
    expect(db.prepare('SELECT COUNT(*) AS n FROM operation_requests').get()!.n).toBe(0);
    expect(initializeDatabase(db)).toBe(false);
  } finally { db.close(); }
});

test('migrates version 2 without changing idempotency records', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db);
    db.exec("DROP TABLE source_report_checks; DROP TABLE source_reconciliations; DROP TABLE source_versions; DROP TABLE source_records; DROP TABLE return_allocations; DROP TABLE returns; DROP TABLE operation_corrections; DROP TABLE fifo_revisions; DROP TABLE period_closures; DROP TABLE mapping_revisions; DROP INDEX sales_report_date; DROP INDEX receipts_report_date; DROP TABLE audit_events; PRAGMA user_version = 2; INSERT INTO operation_requests VALUES ('key','hash',42)");
    expect(initializeDatabase(db)).toBe(false);
    expect(db.prepare('PRAGMA user_version').get()!.user_version).toBe(schemaVersion);
    expect(db.prepare("SELECT operation_id FROM operation_requests WHERE request_key='key'").get()!.operation_id).toBe(42);
    expect(db.prepare('SELECT COUNT(*) AS n FROM audit_events').get()!.n).toBe(0);
  } finally { db.close(); }
});

test('initial data and schema roll back together on failure', () => {
  const db = openDatabase(':memory:');
  try {
    expect(() => initializeDatabase(db, connection => {
      seed(connection);
      throw new Error('seed failed');
    })).toThrow('seed failed');
    expect(db.prepare('PRAGMA user_version').get()!.user_version).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get()!.n).toBe(0);
    expect(initializeDatabase(db, seed)).toBe(true);
    expect(db.prepare('SELECT COUNT(*) AS n FROM sales').get()!.n).toBe(3);
  } finally { db.close(); }
});

test('demo sessions expire, isolate databases and enforce capacity', () => {
  vi.useFakeTimers();
  const sessions = new DemoSessions();
  try {
    const first = sessions.get(undefined, true);
    expect(sessions.get(first.id).id).toBe(first.id);
    first.db.exec("INSERT INTO products VALUES (3,'SKU-C','Товар В')");
    const second = sessions.get(undefined, true);
    expect(second.db.prepare('SELECT COUNT(*) AS n FROM products').get()!.n).toBe(2);
    for (let i = 2; i < 100; i++) sessions.get(undefined, true);
    expect(() => sessions.get(undefined, true)).toThrow('Demo capacity reached');
    vi.advanceTimersByTime(30 * 60 * 1000 + 1);
    expect(() => sessions.get(first.id)).toThrow('Демо-сессия истекла');
    const fresh = sessions.get(undefined, true);
    expect(fresh.id).not.toBe(first.id);
  } finally { sessions.close(); }
});
