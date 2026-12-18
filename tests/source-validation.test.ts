import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { applySource, reconcileSource, sourceDetail, sourcePage, stageImport } from '../src/server/marketplaces/staging.ts';
import { mapOzonProduct, ozonSale } from './marketplace-fixture.ts';

test('source versions retain history and reject conflicting identities and links', () => {
  const db = openDatabase(':memory:'); initializeDatabase(db, seed); mapOzonProduct(db);
  const row = { externalId: '123', date: '2026-12-05', payload: ozonSale() };
  try {
    expect(() => stageImport(db, 'Ozon', ' ', { rows: [], checks: [] })).toThrow('кабинета');
    expect(stageImport(db, 'Ozon', 'a', { rows: [row, row], checks: [] }).added).toBe(1);
    expect(() => stageImport(db, 'Ozon', 'a', { rows: [row, { ...row, payload: { a: 3 } }], checks: [] })).toThrow('разные версии');
    expect(db.prepare('SELECT COUNT(*) AS n FROM source_versions').get()!.n).toBe(1);
    const first = sourcePage(db, 50, 0).items[0];
    expect(() => reconcileSource(db, 999, first.version, 1, 1, 1, randomUUID())).toThrow('не найдена');
    expect(() => reconcileSource(db, first.id, first.version, 2, 1, 1, randomUUID())).toThrow('Маркетплейс');
    expect(() => reconcileSource(db, first.id, first.version, 1, 1, 1, randomUUID())).toThrow('выручка');
    reconcileSource(db, first.id, first.version, 1, 300000, 1, randomUUID());
    expect(sourceDetail(db, first.id).record.status).toBe('difference');
    stageImport(db, 'Ozon', 'a', { rows: [{ ...row, externalId: '124' }], checks: [] });
    const second = sourcePage(db, 50, 0).items.find(x => x.externalId === '124')!;
    expect(() => reconcileSource(db, second.id, second.version, 1, 300000, 1, randomUUID())).toThrow('другим источником');
    expect(stageImport(db, 'Ozon', 'a', { rows: [], checks: [], coverage: { reports: ['123'] } }).missing).toBe(1);
    expect(() => reconcileSource(db, first.id, first.version, 1, 1, 1, randomUUID())).toThrow('отсутствует');
    expect(() => applySource(db, second.id, second.version, null, { quantity: 1, unitAmount: 1, commission: 0, logistics: 0, advertising: 0 }, 2, 0, randomUUID())).toThrow('Суммы');
  } finally { db.close(); }
});
