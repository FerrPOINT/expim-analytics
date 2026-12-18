import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.ts';
import { addOperation } from '../src/server/operations/operations.ts';
import { closePeriod } from '../src/server/operations/history.ts';
import { updateMappings } from '../src/server/catalog/products.ts';
import { dashboard, saleDetail, salesPage } from '../src/server/reports/reports.ts';
import { ConflictError } from '../src/server/domain/errors.ts';
import { initializeDatabase, schemaVersion } from '../src/server/database/connection.ts';
import { buildApp } from '../src/server/app.ts';
import { allocateFifo } from '../src/server/operations/fifo.ts';
import { transaction } from '../src/server/database/connection.ts';

test('records previous and next FIFO allocations and closes periods atomically', () => {
  const db = fixture();
  try {
    const key = randomUUID();
    addOperation(db, 'receipt', { productId: 1, date: '2026-12-02', quantity: 1, unitAmount: 90000 }, key, 'operator');
    expect(saleDetail(db, 1).revisions).toMatchObject([{ previous_cogs: 180000, next_cogs: 170000, source_kind: 'receipt' }]);
    addOperation(db, 'receipt', { productId: 1, date: '2026-12-02', quantity: 1, unitAmount: 90000 }, key, 'operator');
    expect(saleDetail(db, 1).revisions).toHaveLength(1);
    const closure = randomUUID();
    expect(closePeriod(db, '2026-12-06', closure, 'operator')).toEqual(closePeriod(db, '2026-12-06', closure, 'operator'));
    expect(dashboard(db).closedThrough).toBe('2026-12-06');
    expect(() => addOperation(db, 'receipt', { productId: 1, date: '2026-12-06', quantity: 1, unitAmount: 1 })).toThrow(ConflictError);
    expect(() => closePeriod(db, '2026-12-05', randomUUID())).toThrow(ConflictError);
    expect(() => addOperation(db, 'receipt', { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 1 })).not.toThrow();
  } finally { db.close(); }
});

test('updates marketplace mappings without stealing another product ID', () => {
  const db = fixture();
  try {
    const key = randomUUID();
    const input = { ozonId: 'NEW', wildberriesId: null };
    expect(updateMappings(db, 1, input, key, 'operator')).toEqual({ id: 1 });
    expect(updateMappings(db, 1, input, key, 'operator')).toEqual({ id: 1 });
    expect(dashboard(db).byProduct[0]).toMatchObject(input);
    expect(() => updateMappings(db, 2, input, randomUUID())).toThrow(ConflictError);
    expect(db.prepare('SELECT COUNT(*) AS n FROM mapping_revisions').get()!.n).toBe(1);
  } finally { db.close(); }
});

test('expense filter returns only sales with a positive amount in that category', () => {
  const db = fixture();
  try {
    const result = salesPage(db, undefined, undefined, 50, 0, { expenseCategory: 'commission', marketplace: 'Ozon' });
    expect(result.total).toBe(2);
    db.exec("UPDATE expenses SET amount = 0 WHERE sale_id = 1 AND category = 'commission'");
    expect(salesPage(db, undefined, undefined, 50, 0, { expenseCategory: 'commission', marketplace: 'Ozon' }).total).toBe(1);
  } finally { db.close(); }
});

test('migrates version 3 while preserving operations', () => {
  const db = fixture();
  try {
    db.exec('DROP TABLE source_report_checks; DROP TABLE source_reconciliations; DROP TABLE source_versions; DROP TABLE source_records; DROP TABLE return_allocations; DROP TABLE returns; DROP TABLE operation_corrections; DROP TABLE fifo_revisions; DROP TABLE period_closures; DROP TABLE mapping_revisions; PRAGMA user_version = 3');
    initializeDatabase(db);
    expect(db.prepare('PRAGMA user_version').get()!.user_version).toBe(schemaVersion);
    expect(saleDetail(db, 1).sale.cogs).toBe(180000);
  } finally { db.close(); }
});

test('exposes closure and mapping changes through validated endpoints', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload,
    headers: { 'idempotency-key': randomUUID() } });
  try {
    expect((await post('/api/products/1/mappings', { ozonId: 'NEW', wildberriesId: null })).statusCode).toBe(201);
    expect((await app.inject('/api/products')).json()[0].ozonId).toBe('NEW');
    expect((await post('/api/products/2/mappings', { ozonId: 'NEW', wildberriesId: null })).statusCode).toBe(409);
    expect((await post('/api/products/999/mappings', { ozonId: null, wildberriesId: null })).statusCode).toBe(404);
    expect((await post('/api/period-closures', { through: '2026-12-06' })).statusCode).toBe(201);
    expect((await post('/api/receipts', { productId: 1, date: '2026-12-06', quantity: 1, unitAmount: 100 })).statusCode).toBe(409);
    expect((await post('/api/period-closures', { through: 'invalid' })).statusCode).toBe(400);
  } finally { await app.close(); db.close(); }
});

test('incremental FIFO agrees with a full rebuild for backdated and same-day operations', () => {
  const db = fixture();
  let state = 17;
  const random = (n: number) => { state = (state * 48271) % 2147483647; return state % n; };
  const allocations = () => db.prepare('SELECT * FROM allocations ORDER BY sale_id, receipt_id').all();
  try {
    for (let i = 0; i < 150; i++) {
      const kind = random(3) ? 'receipt' : 'sale';
      const input = { productId: random(2) + 1, date: '2026-12-' + String(random(12) + 1).padStart(2, '0'),
        quantity: random(3) + 1, unitAmount: (random(20) + 1) * 100,
        marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 };
      try { addOperation(db, kind, input); }
      catch (error) { if (error instanceof ConflictError) continue; throw error; }
      const incremental = allocations();
      transaction(db, () => allocateFifo(db));
      expect(allocations()).toEqual(incremental);
    }
  } finally { db.close(); }
});
