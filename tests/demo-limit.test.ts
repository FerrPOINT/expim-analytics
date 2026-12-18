import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase, transaction } from '../src/server/database/connection.ts';
import { demoWriteLimitReached } from '../src/server/demo.ts';

test('demo limit counts all successful writes, including corrections and returns', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db);
  try {
    expect(demoWriteLimitReached(db)).toBe(false);
    const insert = db.prepare('INSERT INTO operation_requests(request_key, fingerprint, operation_id) VALUES (?,?,?)');
    transaction(db, () => { for (let i = 0; i < 499; i++) insert.run('key-' + i, 'fingerprint', i); });
    expect(demoWriteLimitReached(db)).toBe(false);
    insert.run('last', 'fingerprint', 500);
    expect(demoWriteLimitReached(db)).toBe(true);
  } finally { db.close(); }
});
