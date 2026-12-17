import type { DatabaseSync } from 'node:sqlite';
import { ConflictError } from './errors.ts';
type Receipt = { id: number; product_id: number; date: string; quantity: number; unit_cost: number };
type Sale = { id: number; product_id: number; date: string; quantity: number };
// Rebuild allocations in chronological order so backdated receipts and sales are reflected.
// Receipts precede sales on the same day. IDs break ties within each type.
export function allocateFifo(db: DatabaseSync, productId?: number) {
  const receipts = db.prepare('SELECT * FROM receipts WHERE (? IS NULL OR product_id = ?) ORDER BY date, id').all(productId ?? null, productId ?? null) as Receipt[];
  const sales = db.prepare('SELECT * FROM sales WHERE (? IS NULL OR product_id = ?) ORDER BY date, id').all(productId ?? null, productId ?? null) as Sale[];
  const remaining = new Map(receipts.map(r => [r.id, r.quantity]));
  const insert = db.prepare('INSERT INTO allocations(sale_id, receipt_id, quantity) VALUES (?, ?, ?)');
  db.prepare('DELETE FROM allocations WHERE sale_id IN (SELECT id FROM sales WHERE (? IS NULL OR product_id = ?))').run(productId ?? null, productId ?? null);
  for (const sale of sales) {
    let needed = sale.quantity;
    for (const receipt of receipts) {
      if (receipt.product_id !== sale.product_id || receipt.date > sale.date) continue;
      const available = remaining.get(receipt.id)!;
      const quantity = Math.min(available, needed);
      if (quantity > 0) {
        insert.run(sale.id, receipt.id, quantity);
        remaining.set(receipt.id, available - quantity);
        needed -= quantity;
      }
      if (!needed) break;
    }
    if (needed) throw new ConflictError(`Недостаточный остаток для продажи №${sale.id} на ${sale.date}`);
  }
}
