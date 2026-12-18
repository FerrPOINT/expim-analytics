import type { DatabaseSync } from 'node:sqlite';
import { ConflictError } from '../domain/errors.ts';
import { validDate } from '../domain/date.ts';
import { withRequest } from './requests.ts';

type AllocationRow = { sale_id: number; receipt_id: number; quantity: number; unit_cost: number };

export function closedThrough(db: DatabaseSync): string | null {
  return (db.prepare('SELECT MAX(through_date) AS date FROM period_closures').get()!.date as string | null);
}

export function assertOpenPeriod(db: DatabaseSync, date: string) {
  const closed = closedThrough(db);
  if (closed && date <= closed) throw new ConflictError('Период закрыт по ' + closed);
}

export function closePeriod(db: DatabaseSync, through: unknown, key: string, actor?: string) {
  const date = validDate(through);
  return withRequest(db, key, ['close-period', date], () => {
    const previous = closedThrough(db);
    if (previous && date <= previous) throw new ConflictError('Дата закрытия должна быть позже предыдущей');
    return Number(db.prepare('INSERT INTO period_closures(through_date, actor) VALUES (?, ?)').run(date, actor ?? null).lastInsertRowid);
  });
}

export function allocationSnapshot(db: DatabaseSync, product: number, from: string) {
  const rows = db.prepare(`SELECT a.sale_id, a.receipt_id, a.quantity, r.unit_cost
    FROM sales s JOIN allocations a ON a.sale_id = s.id JOIN receipts r ON r.id = a.receipt_id
    WHERE s.product_id = ? AND s.date >= ? ORDER BY a.sale_id, a.receipt_id`)
    .all(product, from) as AllocationRow[];
  return groupAllocations(rows);
}

function groupAllocations(rows: AllocationRow[]) {
  const snapshot = new Map<number, string>();
  const grouped = new Map<number, AllocationRow[]>();
  for (const row of rows) {
    const group = grouped.get(row.sale_id) ?? [];
    group.push(row); grouped.set(row.sale_id, group);
  }
  for (const [id, group] of grouped) snapshot.set(id, JSON.stringify(group));
  return snapshot;
}

export function returnedSnapshots(db: DatabaseSync, product: number, include?: number) {
  const rows = db.prepare(`SELECT a.sale_id, a.receipt_id, a.quantity, r.unit_cost
    FROM sales s JOIN allocations a ON a.sale_id = s.id JOIN receipts r ON r.id = a.receipt_id
    WHERE s.product_id = ? AND a.sale_id IN (SELECT sale_id FROM returns UNION SELECT ?)
    ORDER BY a.sale_id, a.receipt_id`).all(product, include ?? -1) as AllocationRow[];
  return groupAllocations(rows);
}

export function assertReturnedSnapshots(db: DatabaseSync, product: number, before: Map<number, string>, include?: number) {
  if (!before.size) return;
  const after = returnedSnapshots(db, product, include);
  for (const [id, value] of before) if (after.get(id) !== value)
    throw new ConflictError('Изменение затрагивает FIFO продажи с возвратом');
}

export function recordAllocationChanges(db: DatabaseSync, before: Map<number, string>, after: Map<number, string>,
  source: { kind: 'receipt' | 'sale'; id: number; key?: string; actor?: string }) {
  const insert = db.prepare(`INSERT INTO fifo_revisions(sale_id, source_kind, source_id, request_key, actor,
    previous_allocations, next_allocations) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const [sale, previous] of before) {
    const next = after.get(sale);
    if (next && next !== previous) insert.run(sale, source.kind, source.id, source.key ?? null,
      source.actor ?? null, previous, next);
  }
}
