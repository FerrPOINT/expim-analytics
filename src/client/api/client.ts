import type { Dashboard, Inventory, Page, Period, Receipt, ReceiptInput, Sale, SaleDetail, SaleInput, SalesFilter } from '../../shared/contracts.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? 'Не удалось выполнить запрос');
  return body as T;
}

function query(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) params.set(key, String(value));
  return params.toString();
}

export function getDashboard(period: Period = {}, signal?: AbortSignal) {
  return request<Dashboard>('/api/dashboard?' + query(period), { signal });
}
export function getSales(period: Period, offset: number, signal: AbortSignal, filter: SalesFilter = {}) {
  return request<Page<Sale>>('/api/sales?' + query({ ...period, ...filter, offset }), { signal });
}
export function getReceipts(period: Period, offset: number, signal: AbortSignal) {
  return request<Page<Receipt>>('/api/receipts?' + query({ ...period, offset }), { signal });
}
export function getInventory(to: string, offset: number, signal: AbortSignal) {
  return request<Inventory>('/api/inventory?' + query({ to, offset }), { signal });
}
export function getSaleDetail(id: number, signal: AbortSignal) {
  return request<SaleDetail>('/api/sales/' + id, { signal });
}
export function createOperation(kind: 'receipt' | 'sale', input: ReceiptInput | SaleInput) {
  return request<{ id: number }>(kind === 'receipt' ? '/api/receipts' : '/api/sales', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  });
}
