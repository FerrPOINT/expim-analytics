import type { DatabaseSync } from 'node:sqlite';

export function mapOzonProduct(db: DatabaseSync) {
  db.prepare("UPDATE marketplace_products SET external_id = '123' WHERE marketplace = 'Ozon' AND product_id = 1").run();
}
export function ozonSale(revenue = '3000') {
  return { accrued_category: 'POSTING', date: '2026-12-05', posting: { products: [{ sku: 123, quantity: 2,
    commission: { sale_amount: { amount: revenue, currency: 'RUB' } } }] } };
}
