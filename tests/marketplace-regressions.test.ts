import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { addOperation } from '../src/server/operations/operations.ts';
import { fetchOzon } from '../src/server/marketplaces/clients.ts';
import { sourceSale } from '../src/server/marketplaces/source-sale.ts';
import { applySource, reconcileSource, sourcePage, stageImport } from '../src/server/marketplaces/staging.ts';

const ozon = { accrued_category: 'POSTING', date: '2026-12-05', total_amount: { amount: '2700', currency: 'RUB' },
  posting: { products: [{ sku: 123, quantity: 2, commission: { sale_amount: { amount: '3000', currency: 'RUB' } } }] } };

test('normalizes the Ozon monetary contract', () => {
  expect(sourceSale('Ozon', ozon)).toEqual({ product: '123', date: '2026-12-05', quantity: 2, revenue: 300000 });
  expect(() => sourceSale('Ozon', { ...ozon, posting: { products: [{ ...ozon.posting.products[0],
    commission: { sale_amount: { value: '3000', currency: 'RUB' } } }] } })).toThrow();
});

test('incomplete Ozon pagination cannot mark existing records missing', async () => {
  const db = openDatabase(':memory:'); initializeDatabase(db);
  try {
    stageImport(db, 'Ozon', 'account', { rows: [{ externalId: '1', date: '2026-12-05', payload: ozon }], checks: [] });
    await expect(fetchOzon('2026-12-05', '2026-12-05', { clientId: 'x', apiKey: 'x' },
      async () => new Response(JSON.stringify({ accruals: [] })), async () => {})).rejects.toThrow('курсор');
    expect(sourcePage(db, 10, 0).items[0].status).toBe('unlinked');
  } finally { db.close(); }
});

test('a source cannot be silently moved to another sale', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed);
  try {
    db.prepare("UPDATE marketplace_products SET external_id = '123' WHERE marketplace = 'Ozon' AND product_id = 1").run();
    stageImport(db, 'Ozon', 'account', { rows: [{ externalId: '1', date: '2026-12-05', payload: ozon }], checks: [] });
    const source = sourcePage(db, 10, 0).items[0];
    reconcileSource(db, source.id, source.version, 1, 300000, 55000, randomUUID());
    addOperation(db, 'receipt', { productId: 1, date: '2026-12-04', quantity: 2, unitAmount: 100000 }, randomUUID());
    const second = addOperation(db, 'sale', { productId: 1, marketplace: 'Ozon', date: '2026-12-05',
      quantity: 2, unitAmount: 150000, commission: 30000, logistics: 10000, advertising: 15000 }, randomUUID());
    expect(() => reconcileSource(db, source.id, source.version, second.id, 300000, 55000, randomUUID())).toThrow('другой продажей');
    expect(sourcePage(db, 10, 0).items[0].saleId).toBe(1);
  } finally { db.close(); }
});

test('WB requires a matching latest report check to reconcile and invalidates reviewed status on a failed check', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed);
  try {
    db.prepare("UPDATE marketplace_products SET external_id = '123' WHERE marketplace = 'Wildberries' AND product_id = 1").run();
    const payload = { reportType: 1, docTypeName: 'Продажа', sellerOperName: 'Продажа', nmId: 123,
      saleDt: '2026-12-06', quantity: 1, retailAmount: '1500' };
    const rows = [{ externalId: '123:456', date: '2026-12-01', payload }];
    const check = { reportId: '123', currency: 'RUB', expected: { bankPayment: 100 }, actual: { bankPayment: 0 }, matches: false };
    stageImport(db, 'Wildberries', 'account', { rows, checks: [check] });
    const source = sourcePage(db, 10, 0).items[0];
    expect(() => reconcileSource(db, source.id, source.version, 2, 150000, 30000, randomUUID())).toThrow('отчёт');
    const sale = { productId: 1, marketplace: 'Wildberries', date: '2026-12-06', quantity: 1, unitAmount: 150000,
      commission: 15000, logistics: 5000, advertising: 10000 };
    expect(() => applySource(db, source.id, source.version, null, sale, 150000, 30000, randomUUID())).toThrow('отчёт');
    stageImport(db, 'Wildberries', 'account', { rows, checks: [{ ...check, actual: check.expected, matches: true }] });
    reconcileSource(db, source.id, source.version, 2, 150000, 30000, randomUUID());
    expect(sourcePage(db, 10, 0).items[0].status).toBe('reviewed');
    stageImport(db, 'Wildberries', 'account', { rows, checks: [check] });
    expect(sourcePage(db, 10, 0).items[0].status).toBe('difference');
  } finally { db.close(); }
});
