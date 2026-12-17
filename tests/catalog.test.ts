import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';

test('a fresh local database uses only entered catalog and operations', async () => {
  const db = openDatabase(':memory:');
  initializeDatabase(db);
  const app = await buildApp({ database: db });
  const post = (url: string, payload: object, key = randomUUID()) =>
    app.inject({ method: 'POST', url, payload, headers: { 'idempotency-key': key } });
  try {
    const empty = (await app.inject('/api/dashboard')).json();
    expect(empty.dataMode).toBe('local');
    expect(empty.byProduct).toEqual([]);
    expect(empty.byMarketplace).toEqual([]);
    expect(empty.bounds).toEqual({ first: null, last: null });
    const input = { sku: ' SKU-42 ', name: 'Чайник', ozonId: 'oz-42' };
    const key = randomUUID();
    const created = await post('/api/products', input, key);
    expect(created.statusCode).toBe(201);
    expect((await post('/api/products', input, key)).json()).toEqual(created.json());
    expect((await post('/api/products', { ...input, name: 'Другой' }, key)).statusCode).toBe(409);
    expect((await post('/api/products', input)).statusCode).toBe(409);
    expect((await post('/api/products', { sku: 'SKU-43', name: 'Чашка', ozonId: 'oz-42' })).statusCode).toBe(409);
    expect((await post('/api/products', { sku: '  ', name: 'Чашка' })).statusCode).toBe(400);
    expect((await post('/api/products', { sku: 'SKU-43', name: 'Чашка', extra: true })).statusCode).toBe(400);
    const id = created.json().id;
    expect((await post('/api/receipts', { productId: id, date: '2026-01-01', quantity: 3, unitAmount: 12000 })).statusCode).toBe(201);
    expect((await post('/api/sales', { productId: id, date: '2026-01-02', quantity: 1, unitAmount: 20000,
      marketplace: 'Ozon', commission: 1000, logistics: 500, advertising: 0 })).statusCode).toBe(201);
    const report = (await app.inject('/api/dashboard')).json();
    expect(report.totals).toMatchObject({ revenue: 20000, cogs: 12000, expenses: 1500, profit: 6500 });
    expect(report.stockValue).toBe(24000);
    expect(report.byMarketplace.map((m: { name: string }) => m.name)).toEqual(['Ozon']);
    expect(db.prepare('SELECT external_id FROM marketplace_products').get()!.external_id).toBe('oz-42');
    expect((await post('/api/receipts', { productId: id, date: '2026-01-01', quantity: 1, unitAmount: 1 }, key)).statusCode).toBe(409);
  } finally { await app.close(); db.close(); }
});

test('public demo explicitly identifies the task example', async () => {
  const app = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  try {
    const report = (await app.inject('/api/dashboard')).json();
    expect(report.dataMode).toBe('example');
    expect(report.totals.profit).toBe(161000);
  } finally { await app.close(); }
});
