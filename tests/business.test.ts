import { test } from 'vitest';
import assert from 'node:assert/strict';
import { addOperation } from '../src/server/operations/operations.ts';
import { ConflictError } from '../src/server/operations/errors.ts';
import { dashboard } from '../src/server/reports/reports.ts';
import { fixture } from './fixture.ts';

test('FIFO and report totals across marketplaces', () => {
  const db = fixture();
  try {
    const report = dashboard(db, '2026-12-01', '2026-12-31');
    assert.deepEqual(report.totals, { revenue: 690000, cogs: 400000, expenses: 129000,
      quantity: 5, profit: 161000, margin: 161000 / 690000 * 100 });
    assert.equal(report.sales.find(s => s.id === 1)!.cogs, 180000);
    assert.equal(report.stock.reduce((sum, s) => sum + s.value, 0), 280000);
    assert.equal(dashboard(db, '2026-12-06', '2026-12-06').stock[0].quantity, 1);
    assert.equal(dashboard(db, '2027-01-01', '2027-01-31').totals.margin, null);
  } finally { db.close(); }
});

test('backdated receipt reallocates later sales', () => {
  const db = fixture();
  try {
    addOperation(db, 'receipt', { productId: 1, date: '2026-12-02', quantity: 1, unitAmount: 90000 });
    const report = dashboard(db);
    assert.equal(report.sales.find(s => s.id === 1)!.cogs, 170000);
    assert.equal(report.totals.profit, 171000);
    assert.equal(report.stock[0].quantity, 2);
  } finally { db.close(); }
});

test('overselling rolls back sale and expenses', () => {
  const db = fixture();
  try {
    assert.throws(() => addOperation(db, 'sale', { productId: 1, date: '2026-12-08', quantity: 2,
      unitAmount: 150000, marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 }), ConflictError);
    assert.equal(dashboard(db).sales.length, 3);
    assert.equal(dashboard(db).totals.cogs, 400000);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM expenses').get()!.n, 9);
  } finally { db.close(); }
});
