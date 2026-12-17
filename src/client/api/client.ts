import type { Dashboard, Period, ReceiptInput, SaleInput } from '../../shared/contracts.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? 'Не удалось выполнить запрос');
  return body as T;
}
export function getDashboard(period: Period = {}, signal?: AbortSignal) {
  const query = new URLSearchParams(Object.entries(period).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return request<Dashboard>('/api/dashboard?' + query, { signal });
}
export function createOperation(kind: 'receipt' | 'sale', input: ReceiptInput | SaleInput) {
  return request<{ id: number }>(kind === 'receipt' ? '/api/receipts' : '/api/sales', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  });
}
