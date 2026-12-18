import type { DatabaseSync } from 'node:sqlite';
import type { ProductInput } from '../../shared/contracts.ts';
import { ConflictError, InputError, NotFoundError } from '../domain/errors.ts';
import { withRequest } from '../operations/requests.ts';

export function addProduct(db: DatabaseSync, input: ProductInput, key: string, actor?: string) {
  const sku = input.sku.trim();
  const name = input.name.trim();
  const mappings = [
    ['Ozon', input.ozonId?.trim()],
    ['Wildberries', input.wildberriesId?.trim()]
  ] as const;
  if (!sku || !name || mappings.some(([, id]) => id === '')) throw new InputError('Заполните название, SKU и указанные ID');
  return withRequest(db, key, ['product', sku, name, ...mappings], () => {
    if (db.prepare('SELECT 1 FROM products WHERE sku = ?').get(sku))
      throw new ConflictError('Товар с таким SKU уже существует');
    for (const [marketplace, id] of mappings) {
      if (id && db.prepare('SELECT 1 FROM marketplace_products WHERE marketplace = ? AND external_id = ?').get(marketplace, id))
        throw new ConflictError('ID товара уже используется на площадке ' + marketplace);
    }
    const result = db.prepare('INSERT INTO products(sku, name) VALUES (?, ?)').run(sku, name);
    const productId = Number(result.lastInsertRowid);
    const insert = db.prepare('INSERT INTO marketplace_products(marketplace, external_id, product_id) VALUES (?, ?, ?)');
    for (const [marketplace, id] of mappings) if (id) insert.run(marketplace, id, productId);
    return productId;
  }, actor ? { actor, operation: 'product' } : undefined);
}

export function updateMappings(db: DatabaseSync, id: number, input: { ozonId: string | null; wildberriesId: string | null },
  key: string, actor?: string) {
  const next = { ozonId: input.ozonId?.trim() ?? null, wildberriesId: input.wildberriesId?.trim() ?? null };
  if (next.ozonId === '' || next.wildberriesId === '') throw new InputError('Пустой ID укажите как null');
  return withRequest(db, key, ['mappings', id, next], () => {
    if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(id)) throw new NotFoundError('Товар не найден');
    const previous = { ozonId: null as string | null, wildberriesId: null as string | null };
    for (const row of db.prepare('SELECT marketplace, external_id FROM marketplace_products WHERE product_id = ?')
      .all(id) as { marketplace: string; external_id: string }[]) {
      if (row.marketplace === 'Ozon') previous.ozonId = row.external_id;
      else previous.wildberriesId = row.external_id;
    }
    for (const [marketplace, external] of [['Ozon', next.ozonId], ['Wildberries', next.wildberriesId]] as const) {
      if (external && db.prepare('SELECT 1 FROM marketplace_products WHERE marketplace = ? AND external_id = ? AND product_id <> ?')
        .get(marketplace, external, id)) throw new ConflictError('ID товара уже используется на площадке ' + marketplace);
    }
    db.prepare('DELETE FROM marketplace_products WHERE product_id = ?').run(id);
    const insert = db.prepare('INSERT INTO marketplace_products(marketplace, external_id, product_id) VALUES (?, ?, ?)');
    if (next.ozonId) insert.run('Ozon', next.ozonId, id);
    if (next.wildberriesId) insert.run('Wildberries', next.wildberriesId, id);
    db.prepare(`INSERT INTO mapping_revisions(product_id, actor, request_key, previous_mappings, next_mappings)
      VALUES (?, ?, ?, ?, ?)`).run(id, actor ?? null, key, JSON.stringify(previous), JSON.stringify(next));
    return id;
  }, actor ? { actor, operation: 'product' } : undefined);
}
