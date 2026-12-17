import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { initializeDatabase, openDatabase } from './database/connection.ts';
import { seed } from './database/seed.ts';

// Each browser gets its own bounded, disposable database. Public visitors
// cannot alter another visitor's report or the local persistent database.
export class DemoSessions {
  private sessions = new Map<string, { db: DatabaseSync; used: number }>();
  private readonly ttl = 30 * 60 * 1000;
  get(id?: string) {
    const now = Date.now();
    for (const [key, session] of this.sessions) {
      if (now - session.used > this.ttl) { session.db.close(); this.sessions.delete(key); }
    }
    const existing = id && this.sessions.get(id);
    if (existing) { existing.used = now; return { id: id!, db: existing.db, fresh: false }; }
    if (this.sessions.size >= 100) throw new Error('Demo capacity reached');
    const db = openDatabase(':memory:');
    initializeDatabase(db);
    seed(db);
    const key = randomUUID();
    this.sessions.set(key, { db, used: now });
    return { id: key, db, fresh: true };
  }
  close() {
    for (const session of this.sessions.values()) session.db.close();
    this.sessions.clear();
  }
}
