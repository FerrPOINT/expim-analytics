import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { buildApp } from '../src/server/app.ts';

test('file writes are serialized, persisted and return domain errors', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'expim-writer-'));
  const path = join(directory, 'test.sqlite');
  const db = openDatabase(path);
  initializeDatabase(db);
  const app = await buildApp({ database: db });
  const post = (url: string, payload: object, key = randomUUID()) => app.inject({
    method: 'POST', url, headers: { 'idempotency-key': key }, payload
  });
  try {
    const key = randomUUID();
    const [a, b] = await Promise.all([post('/api/products', { sku: 'A', name: 'A' }, key),
      post('/api/products', { sku: 'A', name: 'A' }, key)]);
    expect(a.statusCode).toBe(201);
    expect(b.json()).toEqual(a.json());
    expect((await post('/api/products', { sku: 'A', name: 'Other' })).statusCode).toBe(409);
    expect((await post('/api/products', { sku: ' ', name: 'Other' })).statusCode).toBe(400);
    expect((await post('/api/receipts', { productId: 99, date: '2026-12-01', quantity: 1, unitAmount: 100 })).statusCode).toBe(404);
    expect((await app.inject('/api/products')).json()).toHaveLength(1);
  } finally { await app.close(); db.close(); unlinkSync(path); rmdirSync(directory); }
});
