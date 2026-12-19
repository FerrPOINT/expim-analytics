import { randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { correctOperation } from '../src/server/operations/operations.ts';
import { fetchOzon, fetchWildberries } from '../src/server/marketplaces/clients.ts';
import { sourceSale } from '../src/server/marketplaces/source-sale.ts';
import { applySource, reconcileSource, sourceDetail, stageImport } from '../src/server/marketplaces/staging.ts';
import { mapOzonProduct, ozonSale } from './marketplace-fixture.ts';

test('source identity and revenue remain checked after sale or catalog changes', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed); mapOzonProduct(db);
  const row = { externalId: '123', date: '2026-12-05', payload: ozonSale() };
  const sale = { productId: 1, date: row.date, quantity: 2, unitAmount: 150000, marketplace: 'Ozon',
    commission: 30000, logistics: 10000, advertising: 15000 };
  try {
    stageImport(db, 'Ozon', 'account', { rows: [row], checks: [] });
    const source = sourceDetail(db, 1).record;
    expect(() => applySource(db, source.id, source.version, 1, { ...sale, date: '2026-12-06' }, 300000, 55000, randomUUID()))
      .toThrow('не совпадает');
    expect(() => applySource(db, source.id, source.version, 1, { ...sale, unitAmount: 160000 }, 320000, 55000, randomUUID()))
      .toThrow('не совпадает');
    expect(() => reconcileSource(db, source.id, source.version, 1, 1, 55000, randomUUID())).toThrow('выручка');
    reconcileSource(db, source.id, source.version, 1, 300000, 55000, randomUUID());
    expect(sourceDetail(db, source.id).record.status).toBe('reviewed');
    correctOperation(db, 'sale', 1, { ...sale, marketplace: 'Wildberries' }, randomUUID());
    expect(sourceDetail(db, source.id).record.status).toBe('difference');
    correctOperation(db, 'sale', 1, sale, randomUUID());
    db.prepare("DELETE FROM marketplace_products WHERE marketplace = 'Ozon' AND product_id = 1").run();
    expect(sourceDetail(db, source.id).record.status).toBe('difference');
  } finally { db.close(); }
});

test('unsupported accruals and duplicate report types cannot be posted as sales', () => {
  const wb = { reportType: 1, docTypeName: 'Продажа', sellerOperName: 'Продажа', nmId: 123,
    saleDt: '2026-12-05T12:00:00Z', quantity: 2, retailAmount: '3000' };
  expect(sourceSale('Wildberries', wb)).toEqual({ product: '123', date: '2026-12-05', quantity: 2, revenue: 300000 });
  for (const payload of [{ ...wb, reportType: 2 }, { ...wb, sellerOperName: 'Возврат' }, { ...wb, nmId: 0 }])
    expect(() => sourceSale('Wildberries', payload)).toThrow();
  expect(() => sourceSale('Ozon', { ...ozonSale(), accrued_category: 'NON_ITEM' })).toThrow();
  expect(() => sourceSale('Ozon', { ...ozonSale(), posting: { products: [] } })).toThrow();
  expect(() => sourceSale('Ozon', ozonSale('-3000'))).toThrow();
});

test('rejects malformed or foreign-currency source values', () => {
  const product = ozonSale().posting.products[0];
  const base = ozonSale();
  const withProduct = (value: unknown) => ({ ...base, posting: { products: [value] } });
  for (const payload of [
    { ...base, date: null }, { ...base, date: 'not-a-date' }, { ...base, posting: null },
    { ...base, posting: { products: [product, product] } }, withProduct(null),
    withProduct({ ...product, sku: 0 }), withProduct({ ...product, quantity: 0 }),
    withProduct({ ...product, quantity: 1.5 }), withProduct({ ...product, quantity: 100001 }),
    withProduct({ ...product, commission: null }),
    withProduct({ ...product, commission: { sale_amount: { amount: '10', currency: 'USD' } } }),
    withProduct({ ...product, commission: { sale_amount: { amount: 'bad', currency: 'RUB' } } })
  ]) expect(() => sourceSale('Ozon', payload)).toThrow('однозначной продажи');
  expect(sourceSale('Ozon', base)).toEqual({ product: '123', date: '2026-12-05', quantity: 2, revenue: 300000 });
});

test('WB retries the same cursor after 429 and detects an incorrect payout', async () => {
  const fields = ['deliveryService', 'paidStorage', 'paidAcceptance', 'penalty', 'deduction', 'additionalPayment',
    'cashbackAmount', 'cashbackDiscount', 'cashbackCommissionChange', 'forPay', 'retailAmount'];
  const report = { reportId: 1, dateFrom: '2026-12-01', currency: 'RUB', reportType: 1, bankPaymentSum: '999',
    paymentSchedule: '0', ...Object.fromEntries(fields.map(f => [f + 'Sum', '0'])) };
  const row = { reportId: 1, rrdId: 2, docTypeName: 'Продажа', ...Object.fromEntries(fields.map(f => [f, '0'])) };
  const json = (v: unknown) => new Response(JSON.stringify(v));
  const end = () => new Response(null, { status: 204 });
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json([report])).mockResolvedValueOnce(end())
    .mockResolvedValueOnce(json([row])).mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'X-Ratelimit-Retry': '60' } }))
    .mockResolvedValueOnce(end());
  const wait = vi.fn(async (_ms: number) => {});
  const result = await fetchWildberries('2026-12-01', '2026-12-02', 'test', fetcher, wait);
  expect(result.checks[0]).toMatchObject({ matches: false, expected: { bankPayment: 99900 }, actual: { bankPayment: 0 } });
  expect(fetcher.mock.calls[3][1]?.body).toBe(fetcher.mock.calls[4][1]?.body);
  expect(wait).toHaveBeenCalledWith(60000);
});

test('WB stops on unavailable or excessive retry intervals', async () => {
  const variants: Record<string, string>[] = [{}, { 'Retry-After': '86400' }, { 'X-Ratelimit-Retry': 'invalid' }];
  for (const headers of variants) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429, headers }));
    const wait = vi.fn(async (_ms: number) => {});
    await expect(fetchWildberries('2026-12-01', '2026-12-02', 'test', fetcher, wait)).rejects.toThrow('429');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  }
});

test('Ozon reports API errors and rejects incomplete responses', async () => {
  const credentials = { clientId: 'test', apiKey: 'test' };
  for (const response of [new Response(null, { status: 403 }),
    new Response(null, { status: 429, headers: { 'Retry-After': '60' } }),
    new Response(null, { status: 204 })]) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(fetchOzon('2026-12-01', '2026-12-01', credentials, fetcher, async () => {})).rejects.toThrow();
  }
});

test('unmapped and unsupported source records remain visible without posting', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db);
  try {
    stageImport(db, 'Ozon', 'account', { rows: [
      { externalId: '123', date: '2026-12-05', payload: ozonSale() },
      { externalId: '124', date: '2026-12-05', payload: { accrued_category: 'NON_ITEM' } }
    ], checks: [] });
    expect(sourceDetail(db, 1).sale).toMatchObject({ productId: null, quantity: 2 });
    expect(sourceDetail(db, 2).sale).toBeNull();
  } finally { db.close(); }
});
