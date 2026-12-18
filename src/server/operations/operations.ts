import type { DatabaseSync } from 'node:sqlite';
import { withRequest } from './requests.ts';
import { allocateFifo } from './fifo.ts';
import { InputError, NotFoundError } from '../domain/errors.ts';
import { validDate } from '../domain/date.ts';
import { marketplaces, type Marketplace } from '../../shared/contracts.ts';
import { allocationSnapshot, assertOpenPeriod, assertReturnedSnapshots, recordAllocationChanges, returnedSnapshots } from './history.ts';
import { ConflictError } from '../domain/errors.ts';
type AppliedSource = { fingerprint: unknown; complete: (id: number) => void };
function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new InputError(`Некорректное поле: ${label}`);
  return value;
}
function validateOperation(db: DatabaseSync, kind: 'receipt' | 'sale', input: Record<string, unknown>) {
  const product = integer(input.productId, 1, 2147483647, 'товар');
  if (!db.prepare('SELECT id FROM products WHERE id = ?').get(product)) throw new NotFoundError('Товар не найден');
  const date = validDate(input.date);
  const quantity = integer(input.quantity, 1, 100000, 'количество');
  const price = integer(input.unitAmount, 0, 100000000, 'цена в копейках');
  if (kind === 'sale' && !marketplaces.includes(input.marketplace as Marketplace))
    throw new InputError('Выберите маркетплейс');
  const fees = kind === 'sale' ? ['commission', 'logistics', 'advertising'].map(category =>
    [category, integer(input[category], 0, 100000000, category)] as const) : [];
  return { product, date, quantity, price, fees };
}

export function addOperation(db: DatabaseSync, kind: 'receipt' | 'sale', input: Record<string, unknown>, requestKey?: string, actor?: string, source?: AppliedSource) {
  const { product, date, quantity, price, fees } = validateOperation(db, kind, input);
  return withRequest(db, requestKey, [
    kind, product, date, quantity, price, kind === 'sale' ? input.marketplace : null, fees, ...(source ? [source.fingerprint] : [])
  ], () => {
    assertOpenPeriod(db, date);
    const before = allocationSnapshot(db, product, date);
    const locked = returnedSnapshots(db, product);
    let id: number;
    if (kind === 'receipt') {
      id = Number(db.prepare('INSERT INTO receipts(product_id,date,quantity,unit_cost) VALUES (?,?,?,?)')
        .run(product, date, quantity, price).lastInsertRowid);
    } else {
      id = Number(db.prepare('INSERT INTO sales(product_id,marketplace,date,quantity,unit_price) VALUES (?,?,?,?,?)')
        .run(product, input.marketplace as string, date, quantity, price).lastInsertRowid);
      const insert = db.prepare('INSERT INTO expenses(sale_id,category,amount) VALUES (?,?,?)');
      for (const [category, amount] of fees) insert.run(id, category, amount);
    }
    allocateFifo(db, product, date);
    assertReturnedSnapshots(db, product, locked);
    recordAllocationChanges(db, before, allocationSnapshot(db, product, date), { kind, id, key: requestKey, actor });
    source?.complete(id);
    return id;
  }, actor ? { actor, operation: kind } : undefined);
}

// Product identity remains fixed because receipts and sales participate in its FIFO history.
export function correctOperation(db: DatabaseSync, kind: 'receipt' | 'sale', id: number,
  input: Record<string, unknown>, key: string, actor?: string, source?: AppliedSource) {
  const { product, date, quantity, price, fees } = validateOperation(db, kind, input);
  return withRequest(db, key, ['correct', kind, id, product, date, quantity, price, input.marketplace ?? null, fees,
    ...(source ? [source.fingerprint] : [])], () => {
    const table = kind === 'receipt' ? 'receipts' : 'sales';
    const previous = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
      { product_id: number; date: string } | undefined;
    if (!previous) throw new NotFoundError('Операция не найдена');
    if (previous.product_id !== product) throw new InputError('Нельзя изменить товар операции');
    if (kind === 'receipt' && db.prepare('SELECT 1 FROM return_allocations WHERE receipt_id = ?').get(id))
      throw new ConflictError('Поступление создано возвратом');
    if (kind === 'sale' && db.prepare('SELECT 1 FROM returns WHERE sale_id = ?').get(id))
      throw new ConflictError('Продажа с возвратами не подлежит прямой корректировке');
    assertOpenPeriod(db, previous.date); assertOpenPeriod(db, date);
    const from = previous.date < date ? previous.date : date;
    const before = allocationSnapshot(db, product, from);
    const locked = returnedSnapshots(db, product);
    const previousData = { ...previous, ...(kind === 'sale' && { expenses: db.prepare(
      'SELECT category, amount FROM expenses WHERE sale_id = ? ORDER BY category').all(id) }) };
    if (kind === 'receipt') db.prepare('UPDATE receipts SET date = ?, quantity = ?, unit_cost = ? WHERE id = ?')
      .run(date, quantity, price, id);
    else {
      db.prepare('UPDATE sales SET date = ?, quantity = ?, unit_price = ?, marketplace = ? WHERE id = ?')
        .run(date, quantity, price, input.marketplace as string, id);
      db.prepare('DELETE FROM expenses WHERE sale_id = ?').run(id);
      const insert = db.prepare('INSERT INTO expenses(sale_id,category,amount) VALUES (?,?,?)');
      for (const [category, amount] of fees) insert.run(id, category, amount);
    }
    allocateFifo(db, product, from);
    assertReturnedSnapshots(db, product, locked);
    recordAllocationChanges(db, before, allocationSnapshot(db, product, from), { kind, id, key, actor });
    const next = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    const nextData = { ...next, ...(kind === 'sale' && { expenses: db.prepare(
      'SELECT category, amount FROM expenses WHERE sale_id = ? ORDER BY category').all(id) }) };
    db.prepare(`INSERT INTO operation_corrections(kind,record_id,previous_data,next_data,request_key,actor)
      VALUES (?,?,?,?,?,?)`).run(kind, id, JSON.stringify(previousData), JSON.stringify(nextData), key, actor ?? null);
    source?.complete(id);
    return id;
  });
}
