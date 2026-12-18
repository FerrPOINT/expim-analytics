import { mapOzonProduct, ozonSale } from './marketplace-fixture.ts';
import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { buildApp } from '../src/server/app.ts';
import { stageImport, sourceChecks, reconcileSource } from '../src/server/marketplaces/staging.ts';

test('correction, return and reconciliation endpoints preserve history and validate requests', async () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed); mapOzonProduct(db);
  const app = await buildApp({ database: db });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url,
    headers: { 'idempotency-key': randomUUID() }, payload });
  try {
    const receipt = { productId: 1, date: '2026-12-01', quantity: 1, unitAmount: 90000 };
    expect((await post('/api/receipts/1/corrections', receipt)).statusCode).toBe(201);
    expect((await app.inject('/api/receipts/1/corrections')).json()).toHaveLength(1);
    expect((await app.inject('/api/sales/1/corrections')).json()).toEqual([]);
    const sale = { ...receipt, date: '2026-12-05', quantity: 2, unitAmount: 150000, marketplace: 'Ozon', commission: 30000, logistics: 10000, advertising: 15000 };
    expect((await post('/api/sales/1/corrections', sale)).statusCode).toBe(201);
    expect((await app.inject('/api/sales/1/corrections')).json()).toHaveLength(1);
    expect((await post('/api/returns', { saleId: 1, date: '2026-12-08', quantity: 1 })).statusCode).toBe(201);
    expect((await app.inject('/api/returns')).json().total).toBe(1);
    expect((await post('/api/returns', { saleId: 1, date: '2026-12-08', quantity: 0 })).statusCode).toBe(400);
    stageImport(db, 'Ozon', 'test', { rows: [{ externalId: '123', date: '2026-12-05', payload: ozonSale() }],
      checks: [{ reportId: '1', currency: 'RUB', expected: { total: 1 }, actual: { total: 2 }, matches: false }] });
    expect(sourceChecks(db)[0].matches).toBe(false);
    expect((await app.inject('/api/source-checks')).json()[0].reportId).toBe('1');
    const source = (await app.inject('/api/sources')).json().items[0];
    const input = { version: source.version, saleId: 1, revenue: 300000, expenses: 55000 };
    expect((await post('/api/sources/' + source.id + '/reconciliation', input)).statusCode).toBe(201);
    expect((await app.inject('/api/sources/' + source.id)).json().record.status).toBe('reviewed');
    expect((await post('/api/sources/' + source.id + '/reconciliation', { ...input, version: 999 })).statusCode).toBe(409);
    expect(() => reconcileSource(db, source.id, source.version, 999, 1, 1, randomUUID())).toThrow('Продажа не найдена');
    expect((await app.inject('/api/sources/999')).statusCode).toBe(404);
  } finally { await app.close(); db.close(); }
});
