import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { transaction } from '../database/connection.ts';
import { allocateFifo } from './fifo.ts';
import { ConflictError, InputError, NotFoundError } from '../domain/errors.ts';
import { validDate } from '../domain/date.ts';
import { marketplaces, type Marketplace } from '../../shared/contracts.ts';
function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new InputError(`Некорректное поле: ${label}`);
  return value;
}
export function addOperation(db: DatabaseSync, kind: 'receipt' | 'sale', input: Record<string, unknown>, requestKey?: string) {
  const product = integer(input.productId, 1, 2147483647, 'товар');
  if (!db.prepare('SELECT id FROM products WHERE id = ?').get(product)) throw new NotFoundError('Товар не найден');
  const date = validDate(input.date);
  const quantity = integer(input.quantity, 1, 100000, 'количество');
  const price = integer(input.unitAmount, 0, 100000000, 'цена в копейках');
  if (kind === 'sale' && !marketplaces.includes(input.marketplace as Marketplace))
    throw new InputError('Выберите маркетплейс');
  const fees = kind === 'sale' ? ['commission', 'logistics', 'advertising'].map(category =>
    [category, integer(input[category], 0, 100000000, category)] as const) : [];
  const fingerprint = createHash('sha256').update(JSON.stringify([
    kind, product, date, quantity, price, kind === 'sale' ? input.marketplace : null, fees
  ])).digest('hex');
  return transaction(db, () => {
    if (requestKey) {
      const previous = db.prepare('SELECT fingerprint, operation_id FROM operation_requests WHERE request_key = ?')
        .get(requestKey) as { fingerprint: string; operation_id: number } | undefined;
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new ConflictError('Ключ запроса уже использован для другой операции');
        return { id: previous.operation_id };
      }
    }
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
    allocateFifo(db, product);
    if (requestKey) db.prepare('INSERT INTO operation_requests(request_key, fingerprint, operation_id) VALUES (?,?,?)')
      .run(requestKey, fingerprint, id);
    return { id };
  });
}
