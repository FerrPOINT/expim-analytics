import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { initializeDatabase, openDatabase } from './database/connection.ts';
import { seed } from './database/seed.ts';

export class DemoSessionExpiredError extends Error {}

// Each browser gets its own bounded, disposable database. Public visitors
// cannot alter another visitor's report or the local persistent database.
export class DemoSessions {
  private sessions = new Map<string, { db: DatabaseSync; used: number }>();
  private readonly ttl = 30 * 60 * 1000;
  has(id?: string) {
    const session = id ? this.sessions.get(id) : undefined;
    return !!session && Date.now() - session.used <= this.ttl;
  }
  get(id?: string, allowCreate = true) {
    const now = Date.now();
    for (const [key, session] of this.sessions) {
      if (now - session.used > this.ttl) { session.db.close(); this.sessions.delete(key); }
    }
    const existing = id && this.sessions.get(id);
    if (existing) { existing.used = now; return { id: id!, db: existing.db }; }
    if (!allowCreate) throw new DemoSessionExpiredError('Демо-сессия истекла. Обновите страницу и проверьте журнал.');
    if (this.sessions.size >= 100) throw new Error('Demo capacity reached');
    const db = openDatabase(':memory:');
    try { initializeDatabase(db, seed); }
    catch (error) { db.close(); throw error; }
    const key = randomUUID();
    this.sessions.set(key, { db, used: now });
    return { id: key, db };
  }
  close() {
    for (const session of this.sessions.values()) session.db.close();
    this.sessions.clear();
  }
}
