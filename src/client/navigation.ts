import { marketplaces, type ExpenseCategory, type Period, type SalesFilter } from '../shared/contracts.ts';

export type View = 'overview' | 'operations' | 'inventory' | 'sources';
export type DateRange = Required<Period>;

export function readPeriod(search: string): DateRange | undefined {
  const params = new URLSearchParams(search);
  const from = params.get('from');
  const to = params.get('to');
  const valid = (value: string | null): value is string => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  return valid(from) && valid(to) && from <= to ? { from, to } : undefined;
}

export function periodUrl(range: DateRange) {
  const url = new URL(window.location.href);
  url.searchParams.set('from', range.from);
  url.searchParams.set('to', range.to);
  return url.pathname + url.search + url.hash;
}

export function readRoute(hash: string): { view: View; filter: SalesFilter } {
  const [path, query] = hash.replace(/^#/, '').split('?');
  const view = path === 'operations' || path === 'inventory' || path === 'sources' ? path : 'overview';
  const params = new URLSearchParams(query);
  const product = params.get('productId');
  const marketplace = params.get('marketplace');
  const category = params.get('expenseCategory');
  const id = product && /^[1-9]\d*$/.test(product) ? Number(product) : 0;
  const filter: SalesFilter = {};
  if (view === 'operations') {
    if (Number.isSafeInteger(id) && id > 0 && id <= 2147483647) filter.productId = id;
    const match = marketplaces.find(item => item === marketplace);
    if (match) filter.marketplace = match;
    if (category === 'commission' || category === 'logistics' || category === 'advertising') filter.expenseCategory = category as ExpenseCategory;
  }
  return { view, filter };
}

export function routeHash(view: View, filter: SalesFilter = {}) {
  const params = new URLSearchParams();
  if (view === 'operations') {
    if (filter.productId) params.set('productId', String(filter.productId));
    if (filter.marketplace) params.set('marketplace', filter.marketplace);
    if (filter.expenseCategory) params.set('expenseCategory', filter.expenseCategory);
  }
  return '#' + view + (params.size ? '?' + params.toString() : '');
}
