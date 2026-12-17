import type { DatabaseSync } from 'node:sqlite';
import type { ProductInput } from '../../shared/contracts.ts';
import { ConflictError, InputError } from '../domain/errors.ts';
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
