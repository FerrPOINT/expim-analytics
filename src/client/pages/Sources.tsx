import { useCallback, useRef, useState, type FormEvent } from 'react';
import type { Product, SourceRecord } from '../../shared/contracts.ts';
import { getSaleDetail, getSource, getSourceChecks, getSources, OperationOutcomeUnknown, reconcileSource } from '../data/client.ts';
import { ResourceStatus, useResource } from '../data/useResource.tsx';
import { dateLabel, Modal, money, Pagination, TableScroll } from '../components/ui.tsx';
import { OperationForm, type Correction } from '../components/OperationForm.tsx';

const labels: Record<string, string> = { unlinked: 'Не связано', changed: 'Источник изменился', missing: 'Нет в выгрузке', difference: 'Расхождение', reviewed: 'Проверено оператором' };

export function Sources({ products, onOperationSaved }: { products: Product[]; onOperationSaved: (date: string) => Promise<void> }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const sources = useResource(useCallback(signal => getSources(offset, signal), [offset, revision]));
  const checks = useResource(useCallback(signal => getSourceChecks(signal), [revision]));
  return <>
    <section className="panel"><h2>Записи маркетплейсов</h2>
      <p className="muted">Импорт запускается оператором из командной строки. Сверка сравнивает выбранную продажу с введёнными контрольными суммами.</p>
      {!sources.data ? <ResourceStatus error={sources.error} retry={sources.retry}/> : <>
        {sources.data.items.length ? <TableScroll label="Записи источников"><table><thead><tr><th>Дата</th><th>Площадка</th><th>Источник</th><th>Статус</th><th></th></tr></thead>
          <tbody>{sources.data.items.map(s => <tr key={s.id}><td>{dateLabel(s.date)}</td><td>{s.marketplace}</td><td>{s.externalId}</td>
            <td>{labels[s.status]}</td><td><button className="text-button" onClick={() => setSelected(s.id)}>Открыть</button></td></tr>)}</tbody></table></TableScroll>
          : <p className="empty">Записей пока нет.</p>}
        <Pagination offset={offset} total={sources.data.total} onChange={setOffset}/></>}
    </section>
    <section className="panel"><h2>Контрольные суммы отчётов WB</h2>
      {!checks.data ? <ResourceStatus error={checks.error} retry={checks.retry}/> : checks.data.length ?
        <div className="calculation-list">{checks.data.map(c => <div key={c.id}><span>Отчёт {c.reportId} · {c.currency}
          <small>Ожидалось {c.expected} · Получено {c.actual}</small></span><strong>{c.matches ? 'Совпадает' : 'Расхождение'}</strong></div>)}</div>
        : <p className="empty">Проверенных отчётов пока нет.</p>}
    </section>
    {selected !== null && <SourceForm id={selected} products={products} onClose={() => setSelected(null)}
      onOperationSaved={onOperationSaved} onSaved={() => { setSelected(null); setRevision(n => n + 1); }}/>}
  </>;
}

function SourceForm({ id, products, onClose, onSaved, onOperationSaved }: { id: number; products: Product[]; onClose: () => void; onSaved: () => void;
  onOperationSaved: (date: string) => Promise<void> }) {
  const source = useResource(useCallback(signal => getSource(id, signal), [id]));
  const [posting, setPosting] = useState(false);
  if (!source.data) return <Modal title="Запись источника" onClose={onClose}><ResourceStatus error={source.error} retry={source.retry}/></Modal>;
  if (posting && source.data.sale) return <SourcePostingForm record={source.data.record} payload={source.data.payload} sale={source.data.sale} products={products} onClose={onClose}
    onSaved={async date => { await onOperationSaved(date); onSaved(); }}/>;
  return <ReconcileForm record={source.data.record} payload={source.data.payload} canPost={source.data.sale?.productId != null}
    onClose={onClose} onSaved={onSaved} onPost={() => setPosting(true)}/>;
}

function SourcePostingForm({ record, payload, sale, products, onClose, onSaved }: { record: SourceRecord; payload: string;
  sale: { productId: number | null; date: string; quantity: number; revenue: number }; products: Product[]; onClose: () => void;
  onSaved: (date: string) => Promise<void> }) {
  const detail = useResource(useCallback(async signal => ({ sale: record.saleId ? await getSaleDetail(record.saleId, signal) : null }), [record.saleId]));
  if (!detail.data) return <Modal title="Подготовка продажи" onClose={onClose}><ResourceStatus error={detail.error} retry={detail.retry}/></Modal>;
  const d = detail.data.sale;
  const fee = (category: string) => d?.expenses.find(e => e.category === category)?.amount ?? 0;
  const correction: Correction | undefined = d ? { id: d.sale.id, kind: 'sale', input: { productId: d.sale.product_id,
    date: d.sale.date, quantity: d.sale.quantity, unitAmount: d.sale.unit_price, marketplace: d.sale.marketplace,
    commission: fee('commission'), logistics: fee('logistics'), advertising: fee('advertising') } } : undefined;
  return <OperationForm products={products} date={sale.date} correction={correction} source={{ ...record, payload, sale }} onClose={onClose} onSaved={onSaved}/>;
}

function ReconcileForm({ record, payload, canPost, onClose, onSaved, onPost }: { record: SourceRecord; payload: string; canPost: boolean; onClose: () => void; onSaved: () => void; onPost: () => void }) {
  const pending = useRef<{ input: { version: number; saleId: number; revenue: number; expenses: number }; key: string } | null>(null);
  const [busy, setBusy] = useState(false); const [uncertain, setUncertain] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    if (!pending.current) {
      const form = new FormData(event.currentTarget);
      pending.current = { input: { version: record.version, saleId: Number(form.get('sale')),
        revenue: Math.round(Number(form.get('revenue')) * 100), expenses: Math.round(Number(form.get('expenses')) * 100) }, key: crypto.randomUUID() };
    }
    setBusy(true); setError('');
    try { await reconcileSource(record.id, pending.current.input, pending.current.key); onSaved(); }
    catch (e) {
      setUncertain(e instanceof OperationOutcomeUnknown);
      if (!(e instanceof OperationOutcomeUnknown)) pending.current = null;
      setError(e instanceof Error ? e.message : 'Не удалось сохранить сверку');
    } finally { setBusy(false); }
  }
  return <Modal title={'Сверка · ' + record.externalId} onClose={onClose} closeDisabled={busy}>
    <p>{record.marketplace} · {labels[record.status]}</p>
    <details open><summary>Данные источника</summary><pre>{JSON.stringify(JSON.parse(payload), null, 2)}</pre></details>
    {record.status !== 'missing' && canPost && <button className="secondary" onClick={onPost}>{record.saleId ? 'Исправить связанную продажу' : 'Создать продажу из источника'}</button>}
    {!canPost && <p className="muted">Для проведения нужна однозначная продажа одного товара и его привязка в каталоге.</p>}
    {record.saleId && <p>Продажа №{record.saleId} · выручка {money(record.actualRevenue ?? 0)} / {money(record.expectedRevenue ?? 0)} · расходы {money(record.actualExpenses ?? 0)} / {money(record.expectedExpenses ?? 0)}</p>}
    {canPost && <form className="operation-form" onSubmit={submit}><fieldset className="operation-fields" disabled={busy || uncertain}>
      <label>ID продажи<input name="sale" type="number" min="1" defaultValue={record.saleId ?? undefined} required/></label>
      <label>Контрольная выручка, ₽<input name="revenue" type="number" min="0" step="0.01" defaultValue={record.expectedRevenue === null ? undefined : record.expectedRevenue / 100} required/></label>
      <label>Контрольные расходы, ₽<input name="expenses" type="number" min="0" step="0.01" defaultValue={record.expectedExpenses === null ? undefined : record.expectedExpenses / 100} required/></label>
    </fieldset>{error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy || record.status === 'missing'}>{uncertain ? 'Повторить проверку' : 'Сохранить сверку'}</button>
    </form>}
  </Modal>;
}
