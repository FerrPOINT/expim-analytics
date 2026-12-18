import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { initializeDatabase, openDatabase } from './database/connection.ts';
import { seed } from './database/seed.ts';

export class DemoSessionExpiredError extends Error {}

export function demoWriteLimitReached(db: DatabaseSync, createsRecord = false) {
  if (Number(db.prepare('SELECT COUNT(*) AS n FROM operation_requests').get()!.n) >= 500) return true;
  return createsRecord && Number(db.prepare(
    'SELECT (SELECT COUNT(*) FROM receipts) + (SELECT COUNT(*) FROM sales) + (SELECT COUNT(*) FROM products) AS n'
  ).get()!.n) >= 500;
}

// Each browser gets its own bounded, disposable database. Public visitors
// cannot alter another visitor's report or the local persistent database.
export class DemoSessions {
  private sessions = new Map<string, { db: DatabaseSync; used: number }>();
  readonly publicDatabase = openDatabase(':memory:');
  private readonly ttl = 30 * 60 * 1000;
  constructor() { initializeDatabase(this.publicDatabase, seed); }
  has(id?: string) {
    const session = id ? this.sessions.get(id) : undefined;
    return !!session && Date.now() - session.used <= this.ttl;
  }
  get(id?: string, allowCreate = false) {
    const now = Date.now();
    for (const [key, session] of this.sessions) {
      if (now - session.used > this.ttl) { session.db.close(); this.sessions.delete(key); }
    }
    const existing = id && this.sessions.get(id);
    if (existing) return { id: id!, db: existing.db };
    if (id || !allowCreate) throw new DemoSessionExpiredError('Демо-сессия истекла. Начните новую сессию.');
    if (this.sessions.size >= 100) throw new Error('Demo capacity reached');
    const db = openDatabase(':memory:');
    try { initializeDatabase(db, seed); }
    catch (error) { db.close(); throw error; }
    const key = randomUUID();
    this.sessions.set(key, { db, used: now });
    return { id: key, db };
  }
  reset(id?: string) {
    const session = id ? this.sessions.get(id) : undefined;
    if (session) { session.db.close(); this.sessions.delete(id!); }
  }
  close() {
    for (const session of this.sessions.values()) session.db.close();
    this.sessions.clear();
    this.publicDatabase.close();
  }
}
