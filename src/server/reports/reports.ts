import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { validDate } from '../operations/operations.ts';
import { InputError } from '../operations/errors.ts';
import { marketplaces, type Marketplace, type Receipt, type Allocation, type Product,
  type Lot, type Expense, type Dashboard } from '../../shared/contracts.ts';
const report = readFileSync(new URL('./report.sql', import.meta.url), 'utf8');
export type ReportRow = {
  id: number; date: string; product_id: number; product: string; marketplace: Marketplace;
  quantity: number; unit_price: number; revenue: number; cogs: number; expenses: number;
};
export function dashboard(db: DatabaseSync, from = '0001-01-01', to = '9999-12-31') {
  validDate(from); validDate(to);
  if (from > to) throw new InputError('Начало периода позже окончания');
  const sales = db.prepare(report).all(from, to) as ReportRow[];
  const receipts = db.prepare(`SELECT r.*, p.name AS product FROM receipts r
    JOIN products p ON p.id=r.product_id WHERE r.date BETWEEN ? AND ? ORDER BY r.date DESC,r.id DESC`).all(from, to) as Receipt[];
  const stock = db.prepare(`SELECT p.id, p.name AS product,
    COALESCE(SUM(r.quantity - COALESCE(a.used,0)),0) AS quantity,
    COALESCE(SUM((r.quantity - COALESCE(a.used,0)) * r.unit_cost),0) AS value
    FROM products p LEFT JOIN receipts r ON r.product_id=p.id AND r.date <= ?
    LEFT JOIN (SELECT a.receipt_id, SUM(a.quantity) AS used FROM allocations a
      JOIN sales s ON s.id=a.sale_id WHERE s.date <= ? GROUP BY a.receipt_id) a ON a.receipt_id=r.id
    GROUP BY p.id ORDER BY p.id`).all(to, to) as { id: number; product: string; quantity: number; value: number }[];
  const lots = db.prepare(`SELECT r.id, p.name AS product, r.date, r.unit_cost,
    r.quantity - COALESCE(a.used,0) AS quantity,
    (r.quantity - COALESCE(a.used,0)) * r.unit_cost AS value
    FROM receipts r JOIN products p ON p.id=r.product_id
    LEFT JOIN (SELECT a.receipt_id, SUM(a.quantity) AS used FROM allocations a
      JOIN sales s ON s.id=a.sale_id WHERE s.date <= ? GROUP BY a.receipt_id) a ON a.receipt_id=r.id
    WHERE r.date <= ? AND r.quantity > COALESCE(a.used,0) ORDER BY r.date,r.id`).all(to, to) as Lot[];
  const details = db.prepare(`SELECT a.sale_id, r.id AS receipt_id, r.date, a.quantity, r.unit_cost,
    a.quantity * r.unit_cost AS amount FROM allocations a JOIN receipts r ON r.id=a.receipt_id
    JOIN sales s ON s.id=a.sale_id WHERE s.date BETWEEN ? AND ? ORDER BY r.date,r.id`).all(from, to) as Allocation[];
  const products = db.prepare('SELECT * FROM products ORDER BY id').all() as Product[];
  const bounds = db.prepare(`SELECT MIN(date) AS first, MAX(date) AS last FROM
    (SELECT date FROM receipts UNION ALL SELECT date FROM sales)`).get() as Dashboard['bounds'];
  function summarize(rows: ReportRow[]) {
    const totals = rows.reduce((a, r) => ({
      revenue: a.revenue + r.revenue, cogs: a.cogs + r.cogs,
      expenses: a.expenses + r.expenses, quantity: a.quantity + r.quantity
    }), { revenue: 0, cogs: 0, expenses: 0, quantity: 0 });
    const profit = totals.revenue - totals.cogs - totals.expenses;
    return { ...totals, profit, margin: totals.revenue ? profit / totals.revenue * 100 : null };
  }
  const byProduct = products.map(p => ({
    id: p.id, name: p.name, ...summarize(sales.filter(s => s.product_id === p.id))
  }));
  const byMarketplace = marketplaces.map(name => ({
    name, ...summarize(sales.filter(s => s.marketplace === name))
  }));
  const expenseCategories = db.prepare(`SELECT e.category, SUM(e.amount) AS amount FROM expenses e
    JOIN sales s ON s.id=e.sale_id WHERE s.date BETWEEN ? AND ? GROUP BY e.category`).all(from, to) as Dashboard['expenseCategories'];
  const saleExpenses = db.prepare(`SELECT e.* FROM expenses e JOIN sales s ON s.id=e.sale_id
    WHERE s.date BETWEEN ? AND ?`).all(from, to) as Expense[];
  return { sales, receipts, stock, lots, details, products, bounds, expenseCategories, saleExpenses,
    totals: summarize(sales), byProduct, byMarketplace };
}
