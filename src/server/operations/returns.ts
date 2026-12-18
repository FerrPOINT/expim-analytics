import type { DatabaseSync } from 'node:sqlite';
import { validDate } from '../domain/date.ts';
import { ConflictError, NotFoundError } from '../domain/errors.ts';
import { allocateFifo } from './fifo.ts';
import { allocationSnapshot, assertOpenPeriod, assertReturnedSnapshots, recordAllocationChanges, returnedSnapshots } from './history.ts';
import { withRequest } from './requests.ts';

export function addReturn(db: DatabaseSync, saleId: number, dateInput: string, quantity: number, key: string, actor?: string) {
  const date = validDate(dateInput);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) throw new ConflictError('Некорректное количество возврата');
  return withRequest(db, key, ['return', saleId, date, quantity], () => {
    const sale = db.prepare('SELECT product_id, date, quantity FROM sales WHERE id = ?').get(saleId) as
      { product_id: number; date: string; quantity: number } | undefined;
    if (!sale) throw new NotFoundError('Продажа не найдена');
    assertOpenPeriod(db, date);
    if (date < sale.date) throw new ConflictError('Возврат раньше продажи');
    const returned = Number(db.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM returns WHERE sale_id = ?').get(saleId)!.n);
    if (quantity > sale.quantity - returned) throw new ConflictError('Количество возврата превышает проданное');
    const locked = returnedSnapshots(db, sale.product_id, saleId);
    const before = allocationSnapshot(db, sale.product_id, date);
    const lots = db.prepare(`SELECT a.receipt_id, a.quantity - COALESCE((
      SELECT SUM(ra.quantity) FROM return_allocations ra JOIN returns r ON r.id = ra.return_id
      WHERE r.sale_id = a.sale_id AND ra.source_receipt_id = a.receipt_id),0) AS available, p.unit_cost
      FROM allocations a JOIN receipts p ON p.id = a.receipt_id WHERE a.sale_id = ? ORDER BY p.date, p.id`)
      .all(saleId) as { receipt_id: number; available: number; unit_cost: number }[];
    const id = Number(db.prepare('INSERT INTO returns(sale_id,date,quantity,actor) VALUES (?,?,?,?)')
      .run(saleId, date, quantity, actor ?? null).lastInsertRowid);
    let remaining = quantity;
    let firstReceipt = 0;
    for (const lot of lots) {
      const count = Math.min(remaining, lot.available);
      if (count <= 0) continue;
      const receipt = Number(db.prepare('INSERT INTO receipts(product_id,date,quantity,unit_cost) VALUES (?,?,?,?)')
        .run(sale.product_id, date, count, lot.unit_cost).lastInsertRowid);
      if (!firstReceipt) firstReceipt = receipt;
      db.prepare('INSERT INTO return_allocations(return_id,source_receipt_id,receipt_id,quantity) VALUES (?,?,?,?)')
        .run(id, lot.receipt_id, receipt, count);
      remaining -= count;
      if (!remaining) break;
    }
    if (remaining) throw new ConflictError('Не найдены исходные партии возврата');
    allocateFifo(db, sale.product_id, date);
    assertReturnedSnapshots(db, sale.product_id, locked, saleId);
    recordAllocationChanges(db, before, allocationSnapshot(db, sale.product_id, date), { kind: 'receipt', id: firstReceipt, key, actor });
    return id;
  });
}
