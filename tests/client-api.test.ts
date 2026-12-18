// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createOperation, createProduct, getDashboard, getInventory, getReceipts, getSaleDetail, getSales, OperationOutcomeUnknown, pendingWrite, recoverPending, resetDemo } from '../src/client/data/client.ts';
import { sampleDashboard } from './client-fixture.ts';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => localStorage.clear());

test('encodes period and forwards cancellation to fetch', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => sampleDashboard });
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  expect(await getDashboard({ from: '2026-12-01', to: '2026-12-07' }, signal)).toEqual(sampleDashboard);
  expect(fetcher).toHaveBeenCalledWith('/api/dashboard?from=2026-12-01&to=2026-12-07', { signal: expect.any(AbortSignal) });
  await getDashboard();
  expect(fetcher).toHaveBeenLastCalledWith('/api/dashboard?', { signal: expect.any(AbortSignal) });
});

test('posts operations to their respective endpoints and exposes API errors', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 4 }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Недостаточный остаток' }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({}) });
  vi.stubGlobal('fetch', fetcher);
  const receipt = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 90000 };
  const key = '12345678-1234-4234-8234-123456789abc';
  expect(await createOperation('receipt', receipt, key)).toEqual({ id: 4 });
  expect(fetcher).toHaveBeenCalledWith('/api/receipts', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(receipt), signal: expect.any(AbortSignal)
  });
  const sale = { ...receipt, marketplace: 'Ozon' as const, commission: 0, logistics: 0, advertising: 0 };
  await expect(createOperation('sale', sale, key)).rejects.toThrow('Недостаточный остаток');
  expect(fetcher.mock.calls[1][0]).toBe('/api/sales');
  await expect(getDashboard()).rejects.toThrow('Не удалось выполнить запрос');
});

test('network failures and server errors leave the operation outcome unknown', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: 'failure' }) })
    .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({}) });
  vi.stubGlobal('fetch', fetcher);
  const input = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100 };
  for (let i = 0; i < 3; i++)
    await expect(createOperation('receipt', input, 'key')).rejects.toBeInstanceOf(OperationOutcomeUnknown);
});

test('persists an uncertain write and recovers it with the original key', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ id: 8 }) });
  vi.stubGlobal('fetch', fetcher);
  const input = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100 };
  await expect(createOperation('receipt', input, 'original-key')).rejects.toBeInstanceOf(OperationOutcomeUnknown);
  expect(pendingWrite()).toMatchObject({ key: 'original-key', input });
  await expect(createOperation('receipt', input, 'other-key')).rejects.toThrow('незавершённый');
  await expect(recoverPending()).resolves.toEqual({ id: 8 });
  expect(fetcher.mock.calls[0][1].headers).toEqual(fetcher.mock.calls[1][1].headers);
  expect(pendingWrite()).toBeNull();
});

test('handles read cancellation, unavailable services and empty recovery', async () => {
  const controller = new AbortController();
  controller.abort();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  await expect(getDashboard({}, controller.signal)).rejects.toThrow('offline');
  await expect(getDashboard()).rejects.toThrow('Не удалось получить данные');
  expect(() => recoverPending()).toThrow('Нет незавершённого запроса');
});

test('creates a demo session before writing and reports failed resets', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) })
    .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ id: 2 }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Ошибка сброса' }) });
  vi.stubGlobal('fetch', fetcher);
  await createProduct({ sku: 'A', name: 'A' }, 'key', true);
  expect(fetcher.mock.calls[0][0]).toBe('/api/demo/session');
  await expect(resetDemo()).rejects.toThrow('Ошибка сброса');
});

test('posts a product to the catalog endpoint', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: 7 }) });
  vi.stubGlobal('fetch', fetcher);
  const input = { sku: 'C-1', name: 'Чашка' };
  expect(await createProduct(input, 'key')).toEqual({ id: 7 });
  expect(fetcher.mock.calls[0][0]).toBe('/api/products');
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual(input);
});

test('requests individual resources with paging and cancellation', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  const period = { from: '2026-12-01', to: '2026-12-07' };
  await getSales(period, 50, signal);
  await getReceipts(period, 0, signal);
  await getInventory(period.to, 50, signal);
  await getSaleDetail(7, signal);
  expect(fetcher.mock.calls).toEqual([
    ['/api/sales?from=2026-12-01&to=2026-12-07&offset=50', { signal: expect.any(AbortSignal) }],
    ['/api/receipts?from=2026-12-01&to=2026-12-07&offset=0', { signal: expect.any(AbortSignal) }],
    ['/api/inventory?to=2026-12-07&offset=50', { signal: expect.any(AbortSignal) }],
    ['/api/sales/7', { signal: expect.any(AbortSignal) }]
  ]);
});
