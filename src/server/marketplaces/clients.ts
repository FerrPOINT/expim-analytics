import { validDate } from '../domain/date.ts';

export type SourceRow = { externalId: string; date: string; payload: Record<string, unknown> };
export type ReportCheck = { reportId: string; currency: string; expected: Record<string, number>; actual: Record<string, number>; matches: boolean };
export type ImportResult = { rows: SourceRow[]; checks: ReportCheck[]; coverage?: { dates: string[] } | { reports: string[] } };
type Fetch = typeof fetch;
type ObjectRow = Record<string, unknown>;

// Some marketplace identifiers exceed the JavaScript safe integer range.
export function parseMarketplaceJson(text: string): unknown {
  return JSON.parse(text, (_key: string, value: unknown, context?: { source: string }) =>
    typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value) && context ? context.source : value);
}
function object(value: unknown): ObjectRow {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Некорректный ответ маркетплейса');
  return value as ObjectRow;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('В ответе маркетплейса отсутствует список');
  return value;
}
function identifier(value: unknown): string {
  const id = String(value ?? '');
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Некорректный идентификатор маркетплейса');
  return id;
}
export function marketplaceCents(value: unknown): number {
  const text = String(value ?? '');
  const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(text);
  if (!match) throw new Error('Некорректная денежная сумма маркетплейса');
  const result = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw new Error('Сумма превышает допустимый диапазон');
  return match[1] ? -result : result;
}
function days(from: string, to: string) {
  validDate(from); validDate(to);
  const start = Date.parse(from + 'T00:00:00Z'); const end = Date.parse(to + 'T00:00:00Z');
  if (end < start || (end - start) / 86400000 >= 31) throw new Error('Укажите период от 1 до 31 дня');
  return Array.from({ length: (end - start) / 86400000 + 1 }, (_, i) => new Date(start + i * 86400000).toISOString().slice(0, 10));
}
async function post(fetcher: Fetch, url: string, headers: Record<string, string>, body: string): Promise<unknown | null> {
  const response = await fetcher(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body,
    signal: AbortSignal.timeout(30000), redirect: 'error' });
  if (response.status === 204) return null;
  if (!response.ok) {
    const retry = response.headers.get('X-Ratelimit-Retry') ?? response.headers.get('Retry-After');
    throw new Error(`API маркетплейса вернул HTTP ${response.status}` + (retry ? `, повтор через ${retry} сек.` : ''));
  }
  return parseMarketplaceJson(await response.text());
}
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// WB requires the same cursor to be retried after the interval in its response.
async function wbPost(fetcher: Fetch, url: string, headers: Record<string, string>, body: string,
  wait: (ms: number) => Promise<unknown>) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body, signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (response.status === 204) return null;
    if (response.ok) return parseMarketplaceJson(await response.text());
    const retry = response.headers.get('X-Ratelimit-Retry') ?? response.headers.get('Retry-After');
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 0;
    if (response.status === 429 && attempt < 3 && seconds > 0 && seconds <= 120) {
      await wait(seconds * 1000);
      continue;
    }
    throw new Error(`API маркетплейса вернул HTTP ${response.status}` + (retry ? `, повтор через ${retry} сек.` : ''));
  }
}

export async function fetchOzon(from: string, to: string, credentials: { clientId: string; apiKey: string }, fetcher: Fetch = fetch,
  wait: (ms: number) => Promise<unknown> = pause): Promise<ImportResult> {
  const rows: SourceRow[] = []; let first = true;
  for (const date of days(from, to)) {
    let cursor = ''; const seen = new Set<string>();
    do {
      if (!first) await wait(1000); first = false;
      const page = object(await post(fetcher, 'https://api-seller.ozon.ru/v1/finance/accrual/by-day',
        { 'Client-Id': credentials.clientId, 'Api-Key': credentials.apiKey }, JSON.stringify({ date, last_id: cursor })));
      for (const item of list(page.accruals)) {
        const payload = object(item);
        const total = object(payload.total_amount);
        if (total.currency !== 'RUB') throw new Error('Поддерживается только валюта RUB');
        rows.push({ externalId: identifier(payload.accrual_id), date, payload });
      }
      if (typeof page.last_id !== 'string') throw new Error('Ozon не указал курсор выгрузки');
      const next = page.last_id;
      if (next && seen.has(next)) throw new Error('Ozon повторил курсор');
      if (next) seen.add(next);
      cursor = next;
    } while (cursor);
  }
  return { rows, checks: [], coverage: { dates: days(from, to) } };
}

export async function fetchWildberries(from: string, to: string, token: string, fetcher: Fetch = fetch,
  wait: (ms: number) => Promise<unknown> = pause): Promise<ImportResult> {
  days(from, to);
  const root = 'https://finance-api.wildberries.ru/api/finance/v1/sales-reports';
  const headers = { Authorization: token }; const reports: ObjectRow[] = []; let offset = 0;
  for (;;) {
    const page = await wbPost(fetcher, root + '/list', headers, JSON.stringify({ dateFrom: from, dateTo: to, period: 'weekly', limit: 1000, offset }), wait);
    if (page === null) break;
    const items = list(page).map(object);
    if (!items.length) throw new Error('WB вернул пустую страницу без HTTP 204');
    reports.push(...items); offset += items.length;
    await wait(60000);
  }
  const rows: SourceRow[] = []; const checks: ReportCheck[] = [];
  const reportIds = new Set<string>();
  let firstDetail = true;
  for (const report of reports) {
    const reportId = identifier(report.reportId);
    if (reportIds.has(reportId)) throw new Error('WB повторил отчёт');
    reportIds.add(reportId);
    const date = validDate(String(report.dateFrom).slice(0, 10));
    const currency = String(report.currency ?? '');
    if (!currency) throw new Error('WB не указал валюту отчёта');
    if (currency !== 'RUB') throw new Error('Поддерживается только валюта RUB');
    const fields = ['deliveryService', 'paidStorage', 'paidAcceptance', 'penalty', 'deduction', 'additionalPayment',
      'cashbackAmount', 'cashbackDiscount', 'cashbackCommissionChange', 'forPay', 'retailAmount'] as const;
    const expected: Record<string, number> = {}; const actual: Record<string, number> = {};
    for (const field of fields) { expected[field] = marketplaceCents(report[field + 'Sum']); actual[field] = 0; }
    expected.bankPayment = marketplaceCents(report.bankPaymentSum);
    const paymentSchedule = marketplaceCents(report.paymentSchedule);
    let cursor = '0'; const seen = new Set<string>();
    for (;;) {
      if (!firstDetail) await wait(60000);
      firstDetail = false;
      const page = await wbPost(fetcher, root + '/detailed/' + reportId, headers, `{"limit":100000,"rrdId":${cursor}}`, wait);
      if (page === null) break;
      const items = list(page).map(object);
      if (!items.length) throw new Error('WB вернул пустую страницу без HTTP 204');
      for (const payload of items) {
        if (identifier(payload.reportId) !== reportId) throw new Error('WB вернул другой отчёт');
        const rowId = identifier(payload.rrdId);
        rows.push({ externalId: reportId + ':' + rowId, date, payload: { ...payload, reportType: report.reportType } });
        for (const field of fields) {
          const sign = field === 'forPay' || field === 'retailAmount' || field.startsWith('cashback')
            ? payload.docTypeName === 'Продажа' ? 1 : payload.docTypeName === 'Возврат' ? -1 : 0 : 1;
          const sum = actual[field] + sign * marketplaceCents(payload[field]);
          if (!Number.isSafeInteger(sum)) throw new Error('Сумма превышает допустимый диапазон');
          actual[field] = sum;
        }
      }
      cursor = identifier(items.at(-1)!.rrdId);
      if (seen.has(cursor)) throw new Error('WB повторил курсор');
      seen.add(cursor);
    }
    actual.bankPayment = actual.forPay - actual.deliveryService - actual.paidStorage - actual.paidAcceptance
      - actual.penalty - actual.deduction - actual.additionalPayment - actual.cashbackAmount
      - actual.cashbackCommissionChange - paymentSchedule;
    if (!Number.isSafeInteger(actual.bankPayment)) throw new Error('Сумма превышает допустимый диапазон');
    checks.push({ reportId, currency, expected, actual, matches: Object.keys(expected).every(field => expected[field] === actual[field]) });
  }
  return { rows, checks, coverage: { reports: [...reportIds] } };
}
