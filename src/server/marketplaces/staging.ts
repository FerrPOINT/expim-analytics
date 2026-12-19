import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database/connection.ts';
import type { Marketplace } from '../../shared/marketplaces.ts';
import type { ImportResult } from './clients.ts';
import { ConflictError, NotFoundError } from '../domain/errors.ts';
import { withRequest } from '../operations/requests.ts';
import { addOperation, correctOperation } from '../operations/operations.ts';
import type { Page, SourceCheck, SourceRecord } from '../../shared/contracts.ts';
import { matchesSourceSale, sourceSale } from './source-sale.ts';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  return JSON.stringify(value);
}

export function stageImport(db: DatabaseSync, marketplace: Marketplace, account: string, result: ImportResult) {
  if (!account.trim() || account.length > 100) throw new Error('Укажите идентификатор кабинета');
  return transaction(db, () => {
    let added = 0; let changed = 0; let unchanged = 0; let missing = 0;
    const seen = new Map<string, string>();
    for (const row of result.rows) {
      const payload = canonical(row.payload);
      const fingerprint = createHash('sha256').update(payload).digest('hex');
      const duplicate = seen.get(row.externalId);
      if (duplicate) {
        if (duplicate !== fingerprint) throw new ConflictError('Один источник вернул разные версии записи в одной выгрузке');
        continue;
      }
      seen.set(row.externalId, fingerprint);
      db.prepare('INSERT OR IGNORE INTO source_records(marketplace,account,external_id,date) VALUES (?,?,?,?)')
        .run(marketplace, account, row.externalId, row.date);
      const source = db.prepare('SELECT id, present FROM source_records WHERE marketplace = ? AND account = ? AND external_id = ?')
        .get(marketplace, account, row.externalId)!;
      const latest = db.prepare('SELECT fingerprint FROM source_versions WHERE source_id = ? ORDER BY id DESC LIMIT 1').get(source.id);
      if (latest?.fingerprint === fingerprint && source.present) { unchanged++; continue; }
      if (latest) changed++; else added++;
      db.prepare('UPDATE source_records SET date = ?, present = 1 WHERE id = ?').run(row.date, source.id);
      db.prepare('INSERT INTO source_versions(source_id,fingerprint,payload) VALUES (?,?,?)').run(source.id, fingerprint, payload);
    }
    if (result.coverage) {
      const coverage = result.coverage;
      const candidates = db.prepare('SELECT id, external_id, date FROM source_records WHERE marketplace = ? AND account = ? AND present = 1')
        .all(marketplace, account) as { id: number; external_id: string; date: string }[];
      const scope = new Set('dates' in coverage ? coverage.dates : coverage.reports);
      const mark = db.prepare('UPDATE source_records SET present = 0 WHERE id = ?');
      for (const row of candidates) {
        const key = 'dates' in coverage ? row.date : row.external_id.split(':')[0];
        if (scope.has(key) && !seen.has(row.external_id)) { mark.run(row.id); missing++; }
      }
    }
    const insert = db.prepare(`INSERT INTO source_report_checks(marketplace,account,report_id,currency,expected,actual,matches)
      VALUES (?,?,?,?,?,?,?)`);
    for (const c of result.checks) insert.run(marketplace, account, c.reportId, c.currency,
      JSON.stringify(c.expected), JSON.stringify(c.actual), Number(c.matches));
    return { added, changed, unchanged, missing, failedChecks: result.checks.filter(c => !c.matches).length };
  });
}

export function reconcileSource(db: DatabaseSync, sourceId: number, versionId: number, saleId: number,
  revenue: number, expenses: number, key: string, actor?: string) {
  return withRequest(db, key, ['reconcile', sourceId, versionId, saleId, revenue, expenses], () =>
    linkSource(db, sourceId, versionId, saleId, revenue, expenses, key, actor));
}

function reportVerified(db: DatabaseSync, account: string, externalId: string): boolean {
  const match = /^([1-9]\d*):([1-9]\d*)$/.exec(externalId);
  if (!match) return false;
  const check = db.prepare(`SELECT matches FROM source_report_checks
    WHERE marketplace = 'Wildberries' AND account = ? AND report_id = ? AND currency = 'RUB'
    ORDER BY id DESC LIMIT 1`).get(account, match[1]);
  return check?.matches === 1;
}

function linkSource(db: DatabaseSync, sourceId: number, versionId: number, saleId: number,
  revenue: number, expenses: number, key: string, actor?: string) {
  const source = db.prepare(`SELECT s.marketplace, s.account, s.external_id, s.present, MAX(v.id) AS version FROM source_records s
    JOIN source_versions v ON v.source_id = s.id WHERE s.id = ? GROUP BY s.id`).get(sourceId);
  if (!source) throw new NotFoundError('Запись источника не найдена');
  if (!source.present) throw new ConflictError('Запись отсутствует в последней выгрузке');
  if (source.version !== versionId) throw new ConflictError('Источник изменился. Обновите список.');
  if (source.marketplace === 'Wildberries' && !reportVerified(db, String(source.account), String(source.external_id)))
    throw new ConflictError('Контрольные суммы отчёта WB не подтверждены');
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as
    { product_id: number; marketplace: Marketplace; date: string; quantity: number; unit_price: number } | undefined;
  if (!sale) throw new NotFoundError('Продажа не найдена');
  if (sale.marketplace !== source.marketplace) throw new ConflictError('Маркетплейс продажи не совпадает с источником');
  const linked = db.prepare('SELECT sale_id FROM source_reconciliations WHERE source_id = ? ORDER BY id DESC LIMIT 1').get(sourceId);
  if (linked && linked.sale_id !== saleId) throw new ConflictError('Источник уже связан с другой продажей');
  const payload = JSON.parse(String(db.prepare('SELECT payload FROM source_versions WHERE id = ?').get(versionId)!.payload));
  if (matchesSourceSale(db, sale.marketplace, payload, sale) !== revenue)
    throw new ConflictError('Контрольная выручка не совпадает с источником');
  const other = db.prepare(`SELECT 1 FROM source_reconciliations r WHERE r.sale_id = ? AND r.source_id <> ?
    AND r.id = (SELECT MAX(x.id) FROM source_reconciliations x WHERE x.source_id = r.source_id)` ).get(saleId, sourceId);
  if (other) throw new ConflictError('Продажа уже связана с другим источником');
  return Number(db.prepare(`INSERT INTO source_reconciliations(source_id,version_id,sale_id,expected_revenue,expected_expenses,actor,request_key)
    VALUES (?,?,?,?,?,?,?)`).run(sourceId, versionId, saleId, revenue, expenses, actor ?? null, key).lastInsertRowid);
}

// The operator supplies a normalized sale and independent control totals. Posting and
// linking the source share the operation transaction and idempotency key.
export function applySource(db: DatabaseSync, sourceId: number, version: number, saleId: number | null,
  sale: Record<string, unknown>, revenue: number, expenses: number, key: string, actor?: string) {
  const amount = Number(sale.quantity) * Number(sale.unitAmount);
  const fees = Number(sale.commission) + Number(sale.logistics) + Number(sale.advertising);
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(fees) || amount !== revenue || fees !== expenses)
    throw new ConflictError('Суммы продажи не совпадают с контрольными');
  const source = { fingerprint: ['source', sourceId, version, saleId, revenue, expenses], complete: (id: number) => {
    linkSource(db, sourceId, version, id, revenue, expenses, key, actor);
  } };
  return saleId === null ? addOperation(db, 'sale', sale, key, actor, source)
    : correctOperation(db, 'sale', saleId, sale, key, actor, source);
}

type SourceRow = { id: number; version: number; marketplace: Marketplace; account: string; externalId: string; date: string;
  present: number; saleId: number | null; versionId: number | null; expectedRevenue: number | null; expectedExpenses: number | null;
  actualRevenue: number | null; actualExpenses: number | null; payload: string; product_id: number | null;
  sale_marketplace: string | null; sale_date: string | null; quantity: number | null; unit_price: number | null };

export function sourcePage(db: DatabaseSync, limit: number, offset: number, id?: number): Page<SourceRecord> {
  const where = id === undefined ? '' : 'WHERE s.id = ?';
  const params = id === undefined ? [] : [id];
  const rows = db.prepare(`SELECT s.id, s.marketplace, s.account, s.external_id AS externalId, s.date, s.present,
    v.id AS version, r.version_id AS versionId, r.sale_id AS saleId, r.expected_revenue AS expectedRevenue,
    r.expected_expenses AS expectedExpenses, sale.quantity * sale.unit_price AS actualRevenue, v.payload,
    sale.product_id, sale.marketplace AS sale_marketplace, sale.date AS sale_date, sale.quantity, sale.unit_price,
    CASE WHEN sale.id IS NULL THEN NULL ELSE (SELECT COALESCE(SUM(amount),0) FROM expenses WHERE sale_id = sale.id) END AS actualExpenses
    FROM source_records s JOIN source_versions v ON v.id = (SELECT MAX(id) FROM source_versions WHERE source_id = s.id)
    LEFT JOIN source_reconciliations r ON r.id = (SELECT MAX(id) FROM source_reconciliations WHERE source_id = s.id)
    LEFT JOIN sales sale ON sale.id = r.sale_id ${where} ORDER BY s.date DESC, s.id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as SourceRow[];
  const items = rows.map(({ versionId, present, payload, product_id, sale_marketplace, sale_date, quantity, unit_price, ...row }): SourceRecord => {
    let identityMatches = false;
    if (row.saleId && product_id !== null && sale_marketplace && sale_date && quantity !== null && unit_price !== null) {
      try {
        identityMatches = matchesSourceSale(db, row.marketplace, JSON.parse(payload), { product_id,
          marketplace: sale_marketplace, date: sale_date, quantity, unit_price }) === row.expectedRevenue;
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
      }
    }
    const verified = row.marketplace !== 'Wildberries' || reportVerified(db, row.account, row.externalId);
    return { ...row, status: !present ? 'missing' : !row.saleId ? 'unlinked' : versionId !== row.version ? 'changed' :
      !verified || !identityMatches || row.expectedRevenue !== row.actualRevenue || row.expectedExpenses !== row.actualExpenses ? 'difference' : 'reviewed' };
  });
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM source_records s ${where}`).get(...params)!.n);
  return { items, total };
}

export function sourceDetail(db: DatabaseSync, id: number) {
  const record = sourcePage(db, 1, 0, id).items[0];
  if (!record) throw new NotFoundError('Запись источника не найдена');
  const payload = db.prepare('SELECT payload FROM source_versions WHERE id = ?').get(record.version)!.payload as string;
  const parsed = JSON.parse(payload);
  let normalized: ReturnType<typeof sourceSale>;
  try {
    normalized = sourceSale(record.marketplace, parsed);
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
    return { record, payload, sale: null };
  }
  const mapping = db.prepare('SELECT product_id FROM marketplace_products WHERE marketplace = ? AND external_id = ?')
    .get(record.marketplace, normalized.product);
  const sale = { productId: mapping ? Number(mapping.product_id) : null, date: normalized.date,
    quantity: normalized.quantity, revenue: normalized.revenue };
  return { record, payload, sale };
}

export function sourceChecks(db: DatabaseSync): SourceCheck[] {
  return db.prepare(`SELECT c.id, marketplace, account, report_id AS reportId, currency, expected, actual,
    matches, occurred_at AS occurredAt FROM source_report_checks c WHERE c.id = (SELECT MAX(x.id) FROM source_report_checks x
      WHERE x.marketplace = c.marketplace AND x.account = c.account AND x.report_id = c.report_id AND x.currency = c.currency)
    ORDER BY c.id DESC LIMIT 100`).all().map(row => ({ ...row, matches: Boolean(row.matches) })) as SourceCheck[];
}
