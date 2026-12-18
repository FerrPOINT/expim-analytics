import { mapOzonProduct, ozonSale } from './marketplace-fixture.ts';
import { randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { fetchOzon, fetchWildberries, parseMarketplaceJson } from '../src/server/marketplaces/clients.ts';
import { applySource, reconcileSource, sourceDetail, sourcePage, stageImport } from '../src/server/marketplaces/staging.ts';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { buildApp } from '../src/server/app.ts';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const end = () => new Response(null, { status: 204 });

test('Ozon fetches all cursors and preserves large identifiers', async () => {
  expect(parseMarketplaceJson('{"id":9007199254740993}')).toEqual({ id: '9007199254740993' });
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('{"accruals":[{"accrual_id":9007199254740993,"total_amount":{"currency":"RUB"}}],"last_id":"next"}'))
    .mockResolvedValueOnce(json({ accruals: [], last_id: '' }));
  const result = await fetchOzon('2026-12-01', '2026-12-01', { clientId: 'test', apiKey: 'secret' }, fetcher, async () => {});
  expect(result.rows[0].externalId).toBe('9007199254740993');
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).last_id).toBe('next');
  const repeated = vi.fn<typeof fetch>().mockImplementation(async () => json({ accruals: [], last_id: 'same' }));
  await expect(fetchOzon('2026-12-01', '2026-12-01', { clientId: 'test', apiKey: 'secret' }, repeated, async () => {})).rejects.toThrow('курсор');
});

test('WB reads complete reports and checks signed totals', async () => {
  const fields = ['deliveryService', 'paidStorage', 'paidAcceptance', 'penalty', 'deduction', 'additionalPayment',
    'cashbackAmount', 'cashbackDiscount', 'cashbackCommissionChange', 'forPay', 'retailAmount'];
  const report = { reportId: 123, dateFrom: '2026-12-01', currency: 'RUB', reportType: 1, bankPaymentSum: '10', paymentSchedule: '0', ...Object.fromEntries(fields.map(f => [f + 'Sum', '0'])) };
  const sale = { reportId: 123, rrdId: 456, docTypeName: 'Продажа', ...Object.fromEntries(fields.map(f => [f, '0'])), forPay: '12.34' };
  const returned = { ...sale, rrdId: 457, docTypeName: 'Возврат', forPay: '2.34' };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json([{ ...report, forPaySum: '10' }]))
    .mockResolvedValueOnce(end()).mockResolvedValueOnce(json([sale, returned])).mockResolvedValueOnce(end());
  const result = await fetchWildberries('2026-12-01', '2026-12-07', 'token', fetcher, async () => {});
  expect(result.rows.map(r => r.externalId)).toEqual(['123:456', '123:457']);
  expect(result.checks[0]).toMatchObject({ matches: true, actual: { forPay: 1000 } });
  expect(String(fetcher.mock.calls[3][1]?.body)).toContain('457');
  await expect(fetchWildberries('2026-12-01', '2026-12-07', 'token',
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 })), async () => {})).rejects.toThrow('429');
});

test('staging versions, atomic posting, replay and stale reconciliation', () => {
  const db = openDatabase(':memory:');
  try {
    initializeDatabase(db, seed); mapOzonProduct(db);
    const row = { externalId: '123', date: '2026-12-05', payload: ozonSale() };
    expect(stageImport(db, 'Ozon', 'account', { rows: [row], checks: [] })).toMatchObject({ added: 1 });
    expect(stageImport(db, 'Ozon', 'account', { rows: [row], checks: [] })).toMatchObject({ unchanged: 1 });
    const record = sourcePage(db, 50, 0).items[0];
    const sale = { productId: 1, date: '2026-12-05', quantity: 2, unitAmount: 150000, marketplace: 'Ozon',
      commission: 30000, logistics: 10000, advertising: 15000 };
    const key = randomUUID();
    expect(applySource(db, record.id, record.version, 1, sale, 300000, 55000, key)).toEqual({ id: 1 });
    expect(applySource(db, record.id, record.version, 1, sale, 300000, 55000, key)).toEqual({ id: 1 });
    expect(sourceDetail(db, record.id).record.status).toBe('reviewed');
    expect(stageImport(db, 'Ozon', 'account', { rows: [{ ...row, payload: ozonSale('3100') }], checks: [] })).toMatchObject({ changed: 1 });
    const current = sourceDetail(db, record.id).record;
    expect(current.status).toBe('changed');
    expect(() => reconcileSource(db, record.id, record.version, 1, 300000, 55000, randomUUID())).toThrow('изменился');
    expect(() => applySource(db, record.id, current.version, 1, { ...sale, unitAmount: 155000 }, 300000, 55000, randomUUID())).toThrow('Суммы');
    expect(sourceDetail(db, record.id).record.status).toBe('changed');
    applySource(db, record.id, current.version, 1, { ...sale, unitAmount: 155000 }, 310000, 55000, randomUUID());
    expect(sourceDetail(db, record.id).record.status).toBe('reviewed');
    expect(stageImport(db, 'Ozon', 'account', { rows: [], checks: [], coverage: { dates: ['2026-12-05'] } })).toMatchObject({ missing: 1 });
    expect(sourceDetail(db, record.id).record.status).toBe('missing');
    expect(stageImport(db, 'Ozon', 'account', { rows: [{ ...row, payload: ozonSale('3100') }], checks: [] })).toMatchObject({ changed: 1 });
    expect(sourceDetail(db, record.id).record.status).toBe('changed');
  } finally { db.close(); }
});

test('source routes validate and post only in the local or protected application', async () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed); mapOzonProduct(db);
  stageImport(db, 'Ozon', 'account', { rows: [{ externalId: '123', date: '2026-12-05', payload: ozonSale() }], checks: [] });
  const app = await buildApp({ database: db });
  const demo = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  try {
    const list = await app.inject('/api/sources');
    expect(list.statusCode).toBe(200);
    const source = list.json().items[0];
    const response = await app.inject({ method: 'POST', url: `/api/sources/${source.id}/apply`,
      headers: { 'idempotency-key': randomUUID() }, payload: { version: source.version, saleId: 1,
        sale: { productId: 1, date: '2026-12-05', quantity: 2, unitAmount: 150000, marketplace: 'Ozon', commission: 30000, logistics: 10000, advertising: 15000 },
        revenue: 300000, expenses: 55000 } });
    expect(response.statusCode).toBe(201);
    expect((await app.inject('/api/sources/' + source.id)).json().record.status).toBe('reviewed');
    expect((await demo.inject('/api/sources')).statusCode).toBe(404);
  } finally { await app.close(); await demo.close(); db.close(); }
});
