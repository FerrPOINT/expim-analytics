import type { CorrectionHistory, Dashboard, Inventory, MappingInput, Page, Period, ProductInput, Receipt, ReceiptInput, ReturnRecord, Sale, SaleDetail, SaleInput, SalesFilter, SourceApply, SourceCheck, SourceRecord } from '../../shared/contracts.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const readOnly = !init?.method || init.method === 'GET';
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(15000);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    let response: Response;
    let body: { error?: string } | T;
    try {
      response = await fetch(path, { ...init, signal });
      if (readOnly && attempt === 0 && [502, 503, 504].includes(response.status)) continue;
      body = await response.json();
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      if (readOnly && attempt === 0) continue;
      throw new Error(timeout.aborted ? 'Сервер не ответил вовремя' : 'Не удалось получить данные с сервера', { cause: error });
    }
    if (!response.ok) throw new Error((body as { error?: string })?.error ?? 'Не удалось выполнить запрос');
    return body as T;
  }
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
export function getReturns(period: Period, offset: number, signal: AbortSignal) {
  return request<Page<ReturnRecord>>('/api/returns?' + query({ ...period, offset }), { signal });
}
export function getInventory(to: string, offset: number, signal: AbortSignal) {
  return request<Inventory>('/api/inventory?' + query({ to, offset }), { signal });
}
export function getSaleDetail(id: number, signal: AbortSignal) {
  return request<SaleDetail>('/api/sales/' + id, { signal });
}
export function getCorrectionHistory(kind: 'receipt' | 'sale', id: number, signal: AbortSignal) {
  return request<CorrectionHistory[]>(`/api/${kind === 'receipt' ? 'receipts' : 'sales'}/${id}/corrections`, { signal });
}
export function getSources(offset: number, signal: AbortSignal) { return request<Page<SourceRecord>>('/api/sources?offset=' + offset, { signal }); }
export function getSource(id: number, signal: AbortSignal) { return request<import('../../shared/contracts.ts').SourceDetail>('/api/sources/' + id, { signal }); }
export function getSourceChecks(signal: AbortSignal) { return request<SourceCheck[]>('/api/source-checks', { signal }); }
export function reconcileSource(id: number, input: { version: number; saleId: number; revenue: number; expenses: number }, key: string) {
  return write('/api/sources/' + id + '/reconciliation', input, key, false);
}
export function applySource(id: number, input: SourceApply, key: string) { return write('/api/sources/' + id + '/apply', input, key, false); }
export class OperationOutcomeUnknown extends Error {}
type PendingWrite = { path: string; input: ReceiptInput | SaleInput | ProductInput | MappingInput | { through: string } |
  { saleId: number; date: string; quantity: number } | { version: number; saleId: number; revenue: number; expenses: number } | SourceApply; key: string; demo: boolean };
const pendingKey = 'expim.pending-write';
export function pendingWrite(): PendingWrite | null {
  const value = localStorage.getItem(pendingKey);
  return value ? JSON.parse(value) as PendingWrite : null;
}
function savePending(value: PendingWrite | null) {
  if (value) localStorage.setItem(pendingKey, JSON.stringify(value));
  else localStorage.removeItem(pendingKey);
  window.dispatchEvent(new Event('expim-pending'));
}
export function discardPending() { savePending(null); }
function clearPending(key: string) { if (pendingWrite()?.key === key) discardPending(); }
export function recoverPending() {
  const pending = pendingWrite();
  if (!pending) throw new Error('Нет незавершённого запроса');
  return write(pending.path, pending.input, pending.key, pending.demo);
}
export function closeAccountingPeriod(through: string, key: string, demo: boolean) {
  return write('/api/period-closures', { through }, key, demo);
}
export function createReturn(input: { saleId: number; date: string; quantity: number }, key: string, demo: boolean) {
  return write('/api/returns', input, key, demo);
}
export function saveMappings(id: number, input: MappingInput, key: string, demo: boolean) {
  return write('/api/products/' + id + '/mappings', input, key, demo);
}
export async function resetDemo() {
  return request('/api/demo/reset', { method: 'POST' });
}

export function createOperation(kind: 'receipt' | 'sale', input: ReceiptInput | SaleInput, key: string, demo = false) {
  return write(kind === 'receipt' ? '/api/receipts' : '/api/sales', input, key, demo);
}
export function correctOperation(kind: 'receipt' | 'sale', id: number, input: ReceiptInput | SaleInput, key: string, demo: boolean) {
  return write(`/api/${kind === 'receipt' ? 'receipts' : 'sales'}/${id}/corrections`, input, key, demo);
}
export function createProduct(input: ProductInput, key: string, demo = false) {
  return write('/api/products', input, key, demo);
}
async function write(path: string, input: PendingWrite['input'], key: string, demo: boolean) {
  const previous = pendingWrite();
  if (previous && previous.key !== key) throw new Error('Сначала проверьте незавершённый запрос');
  if (demo) await request('/api/demo/session', { method: 'POST' });
  if (pendingWrite() && pendingWrite()?.key !== key) throw new Error('Сначала проверьте незавершённый запрос');
  if (!previous) savePending({ path, input, key, demo });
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
  if (!response.ok) {
    if (previous) throw new OperationOutcomeUnknown(body.error ?? 'Результат предыдущего запроса неизвестен');
    clearPending(key);
    throw new Error(body.error ?? 'Не удалось сохранить операцию');
  }
  clearPending(key);
  return { id: body.id! };
}
