import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { validDate } from '../domain/date.ts';
import { InputError, NotFoundError } from '../domain/errors.ts';
import { closedThrough } from '../operations/history.ts';
import { type Dashboard, type Expense, type Inventory, type Page,
  type Product, type Receipt, type ReturnRecord, type Sale, type SaleDetail, type SalesFilter, type Totals } from '../../shared/contracts.ts';

const salesQuery = readFileSync(new URL('./report.sql', import.meta.url), 'utf8').trim();
const firstDate = '0000-01-01';
const lastDate = '9999-12-31';

function period(from = firstDate, to = lastDate) {
  validDate(from); validDate(to);
  if (from > to) throw new InputError('Начало периода позже окончания');
  return { from, to };
}

function safeSum(a: number, b: number): number {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new RangeError('Report exceeds the safe integer range');
  return result;
}

function totals(rows: Pick<Sale, 'revenue' | 'cogs' | 'expenses' | 'quantity'>[]): Totals {
  const sum = rows.reduce((a, r) => ({
    revenue: safeSum(a.revenue, r.revenue), cogs: safeSum(a.cogs, r.cogs),
    expenses: safeSum(a.expenses, r.expenses), quantity: safeSum(a.quantity, r.quantity)
  }), { revenue: 0, cogs: 0, expenses: 0, quantity: 0 });
  const profit = safeSum(safeSum(sum.revenue, -sum.cogs), -sum.expenses);
  return { ...sum, profit, margin: sum.revenue > 0 ? profit / sum.revenue * 100 : null };
}

export function products(db: DatabaseSync): Product[] {
  return db.prepare(`SELECT p.id, p.sku, p.name, oz.external_id AS ozonId, wb.external_id AS wildberriesId
    FROM products p LEFT JOIN marketplace_products oz ON oz.product_id = p.id AND oz.marketplace = 'Ozon'
    LEFT JOIN marketplace_products wb ON wb.product_id = p.id AND wb.marketplace = 'Wildberries'
    ORDER BY p.id`).all() as Product[];
}

export function salesPage(db: DatabaseSync, from?: string, to?: string, limit = 50, offset = 0, filter: SalesFilter = {}): Page<Sale> {
  const range = period(from, to);
  const conditions: string[] = [];
  const params: (string | number)[] = [range.from, range.to];
  if (filter.productId !== undefined) { conditions.push('s.product_id = ?'); params.push(filter.productId); }
  if (filter.marketplace !== undefined) { conditions.push('s.marketplace = ?'); params.push(filter.marketplace); }
  if (filter.expenseCategory !== undefined) {
    conditions.push('EXISTS (SELECT 1 FROM expenses e WHERE e.sale_id = s.id AND e.category = ? AND e.amount > 0)');
    params.push(filter.expenseCategory);
  }
  const where = conditions.length ? ' AND ' + conditions.join(' AND ') : '';
  const items = db.prepare(`SELECT * FROM (${salesQuery}${where}) ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as Sale[];
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM sales s WHERE s.date BETWEEN ? AND ?${where}`)
    .get(...params)!.n);
  return { items, total };
}

export function receiptsPage(db: DatabaseSync, from?: string, to?: string, limit = 50, offset = 0): Page<Receipt> {
  const range = period(from, to);
  const items = db.prepare(`SELECT r.*, p.name AS product FROM receipts r
    JOIN products p ON p.id = r.product_id WHERE r.date BETWEEN ? AND ?
    AND NOT EXISTS (SELECT 1 FROM return_allocations ra WHERE ra.receipt_id = r.id)
    ORDER BY r.date DESC, r.id DESC LIMIT ? OFFSET ?`).all(range.from, range.to, limit, offset) as Receipt[];
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM receipts r WHERE date BETWEEN ? AND ?
    AND NOT EXISTS (SELECT 1 FROM return_allocations ra WHERE ra.receipt_id = r.id)`)
    .get(range.from, range.to)!.n);
  return { items, total };
}

const returnQuery = `SELECT r.id, r.sale_id, r.date, r.quantity, p.name AS product, s.marketplace,
  r.quantity * s.unit_price AS revenue, (SELECT SUM(a.quantity * lot.unit_cost) FROM return_allocations a
    JOIN receipts lot ON lot.id = a.receipt_id WHERE a.return_id = r.id) AS cogs,
  s.product_id FROM returns r JOIN sales s ON s.id = r.sale_id JOIN products p ON p.id = s.product_id
  WHERE r.date BETWEEN ? AND ?`;

export function returnsPage(db: DatabaseSync, from?: string, to?: string, limit = 50, offset = 0): Page<ReturnRecord> {
  const range = period(from, to);
  const items = db.prepare(`${returnQuery} ORDER BY r.date DESC, r.id DESC LIMIT ? OFFSET ?`)
    .all(range.from, range.to, limit, offset) as ReturnRecord[];
  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM returns WHERE date BETWEEN ? AND ?').get(range.from, range.to)!.n);
  return { items, total };
}

export function saleDetail(db: DatabaseSync, id: number): SaleDetail {
  const sale = db.prepare(`SELECT * FROM (${salesQuery}) WHERE id = ?`).get(firstDate, lastDate, id) as Sale | undefined;
  if (!sale) throw new NotFoundError('Продажа не найдена');
  const allocations = db.prepare(`SELECT a.sale_id, r.id AS receipt_id, r.date, a.quantity, r.unit_cost,
    a.quantity * r.unit_cost AS amount FROM allocations a JOIN receipts r ON r.id = a.receipt_id
    WHERE a.sale_id = ? ORDER BY r.date, r.id`).all(id) as SaleDetail['allocations'];
  const expenses = db.prepare('SELECT * FROM expenses WHERE sale_id = ? ORDER BY category').all(id) as Expense[];
  const rows = db.prepare(`SELECT occurred_at, source_kind, source_id, previous_allocations, next_allocations
    FROM fifo_revisions WHERE sale_id = ? ORDER BY id`).all(id) as {
      occurred_at: string; source_kind: string; source_id: number; previous_allocations: string; next_allocations: string
    }[];
  const cost = (json: string) => (JSON.parse(json) as { quantity: number; unit_cost: number }[])
    .reduce((sum, row) => safeSum(sum, row.quantity * row.unit_cost), 0);
  const revisions = rows.map(row => ({ occurred_at: row.occurred_at, source_kind: row.source_kind,
    source_id: row.source_id, previous_cogs: cost(row.previous_allocations), next_cogs: cost(row.next_allocations) }));
  const returnedQuantity = Number(db.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM returns WHERE sale_id = ?').get(id)!.n);
  return { sale, returnedQuantity, allocations, expenses, revisions };
}

function stockAt(db: DatabaseSync, to: string) {
  validDate(to);
  return db.prepare(`SELECT p.id, p.name AS product,
    COALESCE(SUM(r.quantity - COALESCE(a.used,0)),0) AS quantity,
    COALESCE(SUM((r.quantity - COALESCE(a.used,0)) * r.unit_cost),0) AS value
    FROM products p LEFT JOIN receipts r ON r.product_id = p.id AND r.date <= ?
    LEFT JOIN (SELECT a.receipt_id, SUM(a.quantity) AS used FROM allocations a
      JOIN sales s ON s.id = a.sale_id WHERE s.date <= ? GROUP BY a.receipt_id) a ON a.receipt_id = r.id
    GROUP BY p.id ORDER BY p.id`).all(to, to) as Inventory['stock'];
}

export function inventory(db: DatabaseSync, to = lastDate, limit = 50, offset = 0): Inventory {
  const stock = stockAt(db, to);
  const lotsQuery = `SELECT r.id, p.name AS product, r.date, r.unit_cost,
    r.quantity - COALESCE(a.used,0) AS quantity,
    (r.quantity - COALESCE(a.used,0)) * r.unit_cost AS value
    FROM receipts r JOIN products p ON p.id = r.product_id
    LEFT JOIN (SELECT a.receipt_id, SUM(a.quantity) AS used FROM allocations a
      JOIN sales s ON s.id = a.sale_id WHERE s.date <= ? GROUP BY a.receipt_id) a ON a.receipt_id = r.id
    WHERE r.date <= ? AND r.quantity > COALESCE(a.used,0)`;
  const lots = db.prepare(`${lotsQuery} ORDER BY r.date, r.id LIMIT ? OFFSET ?`)
    .all(to, to, limit, offset) as Inventory['lots'];
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM (${lotsQuery})`).get(to, to)!.n);
  return { stock, lots, total };
}

export function dashboard(db: DatabaseSync, from?: string, to?: string): Omit<Dashboard, 'dataMode'> {
  const range = period(from, to);
  const salesGroups = db.prepare(`SELECT product_id, marketplace, SUM(revenue) AS revenue,
    SUM(cogs) AS cogs, SUM(expenses) AS expenses, SUM(quantity) AS quantity
    FROM (${salesQuery}) GROUP BY product_id, marketplace`).all(range.from, range.to) as
      (Pick<Sale, 'product_id' | 'marketplace' | 'revenue' | 'cogs' | 'expenses' | 'quantity'>)[];
  const returned = db.prepare(returnQuery).all(range.from, range.to) as (ReturnRecord & { product_id: number })[];
  const grouped = [...salesGroups, ...returned.map(r => ({ product_id: r.product_id, marketplace: r.marketplace,
    revenue: -r.revenue, cogs: -r.cogs, quantity: -r.quantity, expenses: 0 }))];
  const productGroups = new Map<number, typeof grouped>();
  for (const row of grouped) {
    const rows = productGroups.get(row.product_id) ?? [];
    rows.push(row);
    productGroups.set(row.product_id, rows);
  }
  const byProduct = products(db).map(p => ({
    ...p, ...totals(productGroups.get(p.id) ?? [])
  }));
  const activeMarketplaces = [...new Set(grouped.map(row => row.marketplace))].sort();
  const byMarketplace = activeMarketplaces.map(name => ({
    name, ...totals(grouped.filter(row => row.marketplace === name))
  }));
  const expenseCategories = db.prepare(`SELECT e.category, SUM(e.amount) AS amount FROM expenses e
    JOIN sales s ON s.id = e.sale_id WHERE s.date BETWEEN ? AND ? GROUP BY e.category`)
    .all(range.from, range.to) as Dashboard['expenseCategories'];
  const bounds = db.prepare(`SELECT MIN(date) AS first, MAX(date) AS last FROM
    (SELECT date FROM receipts UNION ALL SELECT date FROM sales)`).get() as Dashboard['bounds'];
  return {
    totals: totals(grouped), byProduct, byMarketplace, expenseCategories, bounds, closedThrough: closedThrough(db),
    stockValue: stockAt(db, range.to).reduce((sum, item) => safeSum(sum, item.value), 0),
    recentSales: salesPage(db, range.from, range.to, 5).items
  };
}
