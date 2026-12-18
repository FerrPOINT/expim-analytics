import type { DatabaseSync } from 'node:sqlite';
import { ConflictError } from '../domain/errors.ts';

type Receipt = { id: number; product_id: number; date: string; quantity: number };
type Sale = { id: number; product_id: number; date: string; quantity: number };
type Queue = { receipts: Receipt[]; index: number; remaining: number };

// Called inside the operation transaction. Receipts precede sales on the same
// date; IDs break ties within each type. Each product advances its own cursor.
export function allocateFifo(db: DatabaseSync, productId?: number, from?: string) {
  const clauses: string[] = [];
  const params: (number | string)[] = [];
  if (productId !== undefined) { clauses.push('product_id = ?'); params.push(productId); }
  if (from !== undefined) { clauses.push('date >= ?'); params.push(from); }
  const filter = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
  const sales = db.prepare(`SELECT id, product_id, date, quantity FROM sales${filter} ORDER BY date, id`)
    .all(...params) as Sale[];
  if (!sales.length) return;
  const receiptFilter = productId === undefined ? '' : ' WHERE product_id = ?';
  const receiptParams = productId === undefined ? [] : [productId];
  const receipts = db.prepare(`SELECT id, product_id, date, quantity FROM receipts${receiptFilter} ORDER BY date, id`)
    .all(...receiptParams) as Receipt[];
  const used = new Map<number, number>();
  if (from !== undefined) {
    const prior = db.prepare(`SELECT a.receipt_id, SUM(a.quantity) AS quantity FROM allocations a
      JOIN sales s ON s.id = a.sale_id WHERE s.date < ?${productId === undefined ? '' : ' AND s.product_id = ?'}
      GROUP BY a.receipt_id`).all(from, ...receiptParams) as { receipt_id: number; quantity: number }[];
    for (const row of prior) used.set(row.receipt_id, row.quantity);
  }
  const queues = new Map<number, Queue>();
  for (const receipt of receipts) {
    let queue = queues.get(receipt.product_id);
    if (!queue) {
      queue = { receipts: [], index: 0, remaining: 0 };
      queues.set(receipt.product_id, queue);
    }
    queue.receipts.push({ ...receipt, quantity: receipt.quantity - (used.get(receipt.id) ?? 0) });
  }
  db.prepare(`DELETE FROM allocations WHERE sale_id IN (SELECT id FROM sales${filter})`).run(...params);
  const insert = db.prepare('INSERT INTO allocations(sale_id, receipt_id, quantity) VALUES (?, ?, ?)');
  for (const sale of sales) {
    const queue = queues.get(sale.product_id);
    let needed = sale.quantity;
    while (queue && needed > 0) {
      const receipt = queue.receipts[queue.index];
      if (!receipt || receipt.date > sale.date) break;
      if (receipt.quantity === 0) { queue.index++; continue; }
      if (queue.remaining === 0) queue.remaining = receipt.quantity;
      const quantity = Math.min(queue.remaining, needed);
      insert.run(sale.id, receipt.id, quantity);
      needed -= quantity;
      queue.remaining -= quantity;
      if (queue.remaining === 0) queue.index++;
    }
    if (needed > 0) throw new ConflictError(`Недостаточный остаток для продажи №${sale.id} на ${sale.date}`);
  }
}
