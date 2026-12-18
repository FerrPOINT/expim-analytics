import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { addReturn } from '../src/server/operations/returns.ts';
import { closePeriod } from '../src/server/operations/history.ts';

test('returns reject invalid dates, quantities and missing sales without changing stock', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed);
  try {
    expect(() => addReturn(db, 999, '2026-12-08', 1, randomUUID())).toThrow('не найдена');
    expect(() => addReturn(db, 1, '2026-12-04', 1, randomUUID())).toThrow('раньше продажи');
    for (const n of [0, -1, 1.5, 100001]) expect(() => addReturn(db, 1, '2026-12-08', n, randomUUID())).toThrow('Некорректное');
    closePeriod(db, '2026-12-08', randomUUID());
    expect(() => addReturn(db, 1, '2026-12-08', 1, randomUUID())).toThrow('Период закрыт');
    expect(db.prepare('SELECT COUNT(*) AS n FROM returns').get()!.n).toBe(0);
    addReturn(db, 1, '2026-12-09', 1, randomUUID());
    addReturn(db, 1, '2026-12-10', 1, randomUUID());
    expect(db.prepare('SELECT COUNT(*) AS n FROM returns').get()!.n).toBe(2);
  } finally { db.close(); }
});
