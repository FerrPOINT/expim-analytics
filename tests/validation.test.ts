import { expect, test } from 'vitest';
import { addOperation } from '../src/server/operations/operations.ts';
import { validDate } from '../src/server/domain/date.ts';
import { InputError, NotFoundError, ConflictError } from '../src/server/domain/errors.ts';
import { dashboard, receiptsPage, saleDetail, salesPage } from '../src/server/reports/reports.ts';
import { fixture } from './fixture.ts';

test.each(['2026-02-29', '2026-13-01', '2026-1-01', '', null, 123])('rejects invalid date %s', value => {
  expect(() => validDate(value)).toThrow(InputError);
});

test('accepts leap day and rejects reversed report periods', () => {
  expect(validDate('2028-02-29')).toBe('2028-02-29');
  const db = fixture();
  try { expect(() => dashboard(db, '2026-12-09', '2026-12-01')).toThrow(InputError); }
  finally { db.close(); }
});

test('validates product, amounts, marketplace and fees without changing data', () => {
  const db = fixture();
  const base = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 10000 };
  const sale = { ...base, marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 };
  try {
    expect(() => addOperation(db, 'receipt', { ...base, productId: 99 })).toThrow(NotFoundError);
    for (const patch of [{ quantity: 0 }, { quantity: 1.5 }, { unitAmount: -1 }, { unitAmount: 100000001 }])
      expect(() => addOperation(db, 'receipt', { ...base, ...patch })).toThrow(InputError);
    expect(() => addOperation(db, 'sale', { ...sale, marketplace: 'Other' })).toThrow(InputError);
    expect(() => addOperation(db, 'sale', { ...sale, logistics: -1 })).toThrow(InputError);
    expect(salesPage(db).total).toBe(3);
    expect(receiptsPage(db).total).toBe(3);
  } finally { db.close(); }
});

test('same-day receipts precede sales and ties use IDs', () => {
  const db = fixture();
  try {
    const receipt = addOperation(db, 'receipt', { productId: 2, date: '2026-12-08', quantity: 1, unitAmount: 50000 });
    const sale = addOperation(db, 'sale', { productId: 2, date: '2026-12-08', quantity: 4,
      unitAmount: 70000, marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 });
    const details = saleDetail(db, sale.id).allocations;
    expect(details.map(d => [d.receipt_id, d.quantity])).toEqual([[3, 3], [receipt.id, 1]]);
    expect(details.reduce((sum, d) => sum + d.amount, 0)).toBe(230000);
    expect(() => addOperation(db, 'sale', { productId: 2, date: '2026-12-01', quantity: 1,
      unitAmount: 1, marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 })).toThrow(ConflictError);
    expect(salesPage(db).total).toBe(4);
  } finally { db.close(); }
});
