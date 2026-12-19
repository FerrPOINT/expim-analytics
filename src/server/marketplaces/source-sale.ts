import type { DatabaseSync } from 'node:sqlite';
import type { Marketplace } from '../../shared/marketplaces.ts';
import { validDate } from '../domain/date.ts';
import { marketplaceCents } from './clients.ts';
import { ConflictError } from '../domain/errors.ts';

type SourceSale = { product: string; date: string; quantity: number; revenue: number };
const unsupported = () => new ConflictError('Запись не содержит однозначной продажи одного товара');
function id(value: unknown): string {
  const result = String(value ?? '');
  if (!/^[1-9]\d*$/.test(result)) throw unsupported();
  return result;
}
function quantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 100000) throw unsupported();
  return value;
}
function date(value: unknown): string {
  if (typeof value !== 'string') throw unsupported();
  return validDate(value.slice(0, 10));
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unsupported();
  return value as Record<string, unknown>;
}
function money(value: unknown): number {
  const amount = record(value);
  if (amount.currency !== 'RUB') throw unsupported();
  return marketplaceCents(amount.amount);
}

// Only these source shapes identify one sale unambiguously. Other accruals
// remain available for review without being posted as sales.
export function sourceSale(marketplace: Marketplace, payload: Record<string, unknown>): SourceSale {
  try { return normalizeSale(marketplace, payload); }
  catch { throw unsupported(); }
}

function normalizeSale(marketplace: Marketplace, payload: Record<string, unknown>): SourceSale {
  let result: SourceSale;
  if (marketplace === 'Wildberries') {
    if (payload.reportType !== 1 || payload.docTypeName !== 'Продажа' || payload.sellerOperName !== 'Продажа') throw unsupported();
    result = { product: id(payload.nmId), date: date(payload.saleDt), quantity: quantity(payload.quantity),
      revenue: marketplaceCents(payload.retailAmount) };
  } else {
    if (payload.accrued_category !== 'POSTING') throw unsupported();
    const products = record(payload.posting).products;
    if (!Array.isArray(products) || products.length !== 1) throw unsupported();
    const product = record(products[0]);
    result = { product: id(product.sku), date: date(payload.date), quantity: quantity(product.quantity),
      revenue: money(record(product.commission).sale_amount) };
  }
  if (result.revenue <= 0) throw unsupported();
  return result;
}

export function matchesSourceSale(db: DatabaseSync, marketplace: Marketplace, payload: Record<string, unknown>,
  sale: { product_id: number; marketplace: string; date: string; quantity: number; unit_price: number }): number {
  const expected = sourceSale(marketplace, payload);
  const mapping = db.prepare('SELECT product_id FROM marketplace_products WHERE marketplace = ? AND external_id = ?')
    .get(marketplace, expected.product);
  if (!mapping || mapping.product_id !== sale.product_id || sale.marketplace !== marketplace ||
      sale.date !== expected.date || sale.quantity !== expected.quantity || sale.quantity * sale.unit_price !== expected.revenue)
    throw new ConflictError('Продажа не совпадает с товаром, датой, количеством или выручкой источника');
  return expected.revenue;
}
