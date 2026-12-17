import type { DatabaseSync } from 'node:sqlite';
import { ConflictError } from '../domain/errors.ts';

type Receipt = { id: number; product_id: number; date: string; quantity: number };
type Sale = { id: number; product_id: number; date: string; quantity: number };
type Queue = { receipts: Receipt[]; index: number; remaining: number };

// Called inside the operation transaction. Receipts precede sales on the same
// date; IDs break ties within each type. Each product advances its own cursor.
export function allocateFifo(db: DatabaseSync, productId?: number) {
  const filter = productId === undefined ? '' : ' WHERE product_id = ?';
  const params = productId === undefined ? [] : [productId];
  const receipts = db.prepare(`SELECT id, product_id, date, quantity FROM receipts${filter} ORDER BY date, id`)
    .all(...params) as Receipt[];
  const sales = db.prepare(`SELECT id, product_id, date, quantity FROM sales${filter} ORDER BY date, id`)
    .all(...params) as Sale[];
  const queues = new Map<number, Queue>();
  for (const receipt of receipts) {
    let queue = queues.get(receipt.product_id);
    if (!queue) {
      queue = { receipts: [], index: 0, remaining: 0 };
      queues.set(receipt.product_id, queue);
    }
    queue.receipts.push(receipt);
  }
  db.prepare(`DELETE FROM allocations WHERE sale_id IN (SELECT id FROM sales${filter})`).run(...params);
  const insert = db.prepare('INSERT INTO allocations(sale_id, receipt_id, quantity) VALUES (?, ?, ?)');
  for (const sale of sales) {
    const queue = queues.get(sale.product_id);
    let needed = sale.quantity;
    while (queue && needed > 0) {
      const receipt = queue.receipts[queue.index];
      if (!receipt || receipt.date > sale.date) break;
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
