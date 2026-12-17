import type { Dashboard, Inventory, Page, Period, ProductInput, Receipt, ReceiptInput, Sale, SaleDetail, SaleInput, SalesFilter } from '../../shared/contracts.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let response: Response;
  let body: { error?: string } | T;
  try {
    response = await fetch(path, { ...init, signal });
    body = await response.json();
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new Error(timeout.aborted ? 'Сервер не ответил вовремя' : 'Не удалось получить данные с сервера', { cause: error });
  }
  if (!response.ok) throw new Error((body as { error?: string })?.error ?? 'Не удалось выполнить запрос');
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
export class OperationOutcomeUnknown extends Error {}

export function createOperation(kind: 'receipt' | 'sale', input: ReceiptInput | SaleInput, key: string) {
  return write(kind === 'receipt' ? '/api/receipts' : '/api/sales', input, key);
}
export function createProduct(input: ProductInput, key: string) {
  return write('/api/products', input, key);
}
async function write(path: string, input: ReceiptInput | SaleInput | ProductInput, key: string) {
  let response: Response;
  let body: { id?: number; error?: string };
  try {
    response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(input), signal: AbortSignal.timeout(15000)
    });
    const parsed: unknown = await response.json();
    body = parsed && typeof parsed === 'object' ? parsed as { id?: number; error?: string } : {};
  } catch {
    throw new OperationOutcomeUnknown('Ответ сервера не получен. Повторите проверку той же операции.');
  }
  if (response.status >= 500 || response.status === 408 || (response.ok && !Number.isSafeInteger(body.id)))
    throw new OperationOutcomeUnknown('Результат сохранения неизвестен. Повторите проверку той же операции.');
  if (!response.ok) throw new Error(body.error ?? 'Не удалось сохранить операцию');
  return { id: body.id! };
}
