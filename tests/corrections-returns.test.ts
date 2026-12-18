import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { addOperation, correctOperation } from '../src/server/operations/operations.ts';
import { addReturn } from '../src/server/operations/returns.ts';
import { closePeriod } from '../src/server/operations/history.ts';
import { dashboard, inventory, returnsPage } from '../src/server/reports/reports.ts';

test('corrections recalculate FIFO atomically and retain prior values', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db, seed);
    const key = randomUUID();
    const input = { productId: 1, date: '2026-12-01', quantity: 1, unitAmount: 90000 };
    expect(correctOperation(db, 'receipt', 1, input, key)).toEqual({ id: 1 });
    expect(correctOperation(db, 'receipt', 1, input, key)).toEqual({ id: 1 });
    expect(dashboard(db).totals.cogs).toBe(410000);
    expect(db.prepare('SELECT COUNT(*) AS n FROM operation_corrections').get()!.n).toBe(1);
    expect(() => correctOperation(db, 'receipt', 1, { ...input, quantity: 0 }, randomUUID())).toThrow();
    expect(() => correctOperation(db, 'receipt', 2, { ...input, date: '2026-12-10' }, randomUUID())).toThrow();
    expect(dashboard(db).totals.cogs).toBe(410000);
    closePeriod(db, '2026-12-03', randomUUID());
    expect(() => correctOperation(db, 'receipt', 1, input, randomUUID())).toThrow('Период закрыт');
  } finally { db.close(); }
});

test('partial returns restore original FIFO costs and affect the return date report', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db, seed);
    const key = randomUUID();
    expect(addReturn(db, 1, '2026-12-08', 2, key)).toEqual({ id: 1 });
    expect(addReturn(db, 1, '2026-12-08', 2, key)).toEqual({ id: 1 });
    expect(returnsPage(db).items[0]).toMatchObject({ quantity: 2, revenue: 300000, cogs: 180000 });
    expect(inventory(db, '2026-12-08').stock[0]).toMatchObject({ quantity: 3, value: 280000 });
    expect(dashboard(db, '2026-12-08', '2026-12-08').totals).toMatchObject({ revenue: -300000, cogs: -180000, profit: -120000, margin: null });
    expect(() => addReturn(db, 1, '2026-12-09', 1, randomUUID())).toThrow('превышает');
    expect(() => correctOperation(db, 'receipt', 1, { productId: 1, date: '2026-12-01', quantity: 1, unitAmount: 90000 }, randomUUID())).toThrow('FIFO');
    expect(() => correctOperation(db, 'sale', 1, { productId: 1, date: '2026-12-05', quantity: 2, unitAmount: 150000,
      marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 }, randomUUID())).toThrow('возвратами');
    expect(() => addOperation(db, 'receipt', { productId: 1, date: '2026-12-01', quantity: 1, unitAmount: 1 }, randomUUID())).toThrow('FIFO');
  } finally { db.close(); }
});
