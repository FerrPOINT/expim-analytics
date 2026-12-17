import { afterEach, expect, test, vi } from 'vitest';
import { createOperation, getDashboard, getInventory, getReceipts, getSaleDetail, getSales } from '../src/client/api/client.ts';
import { sampleDashboard } from './client-fixture.ts';

afterEach(() => vi.unstubAllGlobals());

test('encodes period and forwards cancellation to fetch', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => sampleDashboard });
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  expect(await getDashboard({ from: '2026-12-01', to: '2026-12-07' }, signal)).toEqual(sampleDashboard);
  expect(fetcher).toHaveBeenCalledWith('/api/dashboard?from=2026-12-01&to=2026-12-07', { signal });
  await getDashboard();
  expect(fetcher).toHaveBeenLastCalledWith('/api/dashboard?', { signal: undefined });
});

test('posts operations to their respective endpoints and exposes API errors', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 4 }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Недостаточный остаток' }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({}) });
  vi.stubGlobal('fetch', fetcher);
  const receipt = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 90000 };
  expect(await createOperation('receipt', receipt)).toEqual({ id: 4 });
  expect(fetcher).toHaveBeenCalledWith('/api/receipts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(receipt)
  });
  const sale = { ...receipt, marketplace: 'Ozon' as const, commission: 0, logistics: 0, advertising: 0 };
  await expect(createOperation('sale', sale)).rejects.toThrow('Недостаточный остаток');
  expect(fetcher.mock.calls[1][0]).toBe('/api/sales');
  await expect(getDashboard()).rejects.toThrow('Не удалось выполнить запрос');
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
    ['/api/sales?from=2026-12-01&to=2026-12-07&offset=50', { signal }],
    ['/api/receipts?from=2026-12-01&to=2026-12-07&offset=0', { signal }],
    ['/api/inventory?to=2026-12-07&offset=50', { signal }],
    ['/api/sales/7', { signal }]
  ]);
});
