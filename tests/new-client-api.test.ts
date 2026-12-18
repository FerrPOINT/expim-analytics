// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { applySource, correctOperation, createReturn, getCorrectionHistory, getDashboard, getReturns, getSource,
  getSourceChecks, getSources, OperationOutcomeUnknown, reconcileSource, saveMappings } from '../src/client/data/client.ts';

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

test('reads correction, return and source resources with cancellation', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await getReturns({ from: '2026-12-01' }, 50, signal);
  await getCorrectionHistory('receipt', 2, signal);
  await getCorrectionHistory('sale', 3, signal);
  await getSources(50, signal);
  await getSource(4, signal);
  await getSourceChecks(signal);
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/returns?from=2026-12-01&offset=50',
    '/api/receipts/2/corrections', '/api/sales/3/corrections', '/api/sources?offset=50', '/api/sources/4', '/api/source-checks']);
  for (const call of fetcher.mock.calls) expect(call[1].signal.aborted).toBe(false);
});

test('writes corrections, returns, mappings and source decisions with idempotency keys', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: 8 }) });
  vi.stubGlobal('fetch', fetcher);
  const receipt = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100 };
  const sale = { ...receipt, marketplace: 'Ozon' as const, commission: 0, logistics: 0, advertising: 0 };
  await correctOperation('receipt', 2, receipt, 'a', false);
  await correctOperation('sale', 3, sale, 'b', false);
  await createReturn({ saleId: 3, date: '2026-12-09', quantity: 1 }, 'c', false);
  await saveMappings(1, { ozonId: null, wildberriesId: null }, 'd', false);
  await reconcileSource(4, { version: 1, saleId: 3, revenue: 100, expenses: 0 }, 'e');
  await applySource(4, { version: 1, saleId: null, sale, revenue: 100, expenses: 0 }, 'f');
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/receipts/2/corrections', '/api/sales/3/corrections',
    '/api/returns', '/api/products/1/mappings', '/api/sources/4/reconciliation', '/api/sources/4/apply']);
  expect(fetcher.mock.calls.map(call => call[1].headers['Idempotency-Key'])).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
});

test('retries transient reads once and preserves uncertain writes', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ status: 503 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) })
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true, json: async () => ({}) })
    .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: 'failure' }) });
  vi.stubGlobal('fetch', fetcher);
  await expect(getDashboard()).resolves.toEqual({ status: 'ok' });
  await expect(getDashboard()).resolves.toEqual({});
  await expect(createReturn({ saleId: 1, date: '2026-12-09', quantity: 1 }, 'return', false)).rejects.toBeInstanceOf(OperationOutcomeUnknown);
  expect(fetcher).toHaveBeenCalledTimes(5);
});
