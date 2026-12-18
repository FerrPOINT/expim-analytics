import { useCallback, useRef, useState, type FormEvent } from 'react';
import type { Product, ReceiptInput, SaleInput } from '../../shared/contracts.ts';
import { applySource, createOperation, correctOperation, getCorrectionHistory, OperationOutcomeUnknown } from '../data/client.ts';
import { ResourceStatus, useResource } from '../data/useResource.tsx';
import { dateLabel, Modal, money } from './ui.tsx';
import { Select } from './Select.tsx';
import { marketplaces, type Marketplace } from '../../shared/marketplaces.ts';

export type Correction = { id: number; kind: 'receipt' | 'sale'; input: ReceiptInput | SaleInput };
export type SourcePosting = { id: number; version: number; saleId: number | null; marketplace: Marketplace; date: string; payload: string;
  sale: { productId: number | null; date: string; quantity: number; revenue: number } };
export function OperationForm({ products, date, onClose, onSaved, demo = false, correction, source }: {
  products: Pick<Product, 'id' | 'sku' | 'name'>[]; date: string; onClose: () => void; onSaved: (date: string) => Promise<void>; demo?: boolean; correction?: Correction; source?: SourcePosting;
}) {
  const [kind, setKind] = useState<'receipt' | 'sale'>(source ? 'sale' : correction?.kind ?? 'receipt');
  const [product, setProduct] = useState(String(correction?.input.productId ?? source?.sale.productId ?? products[0]?.id ?? ''));
  const sale = correction?.kind === 'sale' ? correction.input as SaleInput : undefined;
  const [marketplace, setMarketplace] = useState<Marketplace>(source?.marketplace ?? sale?.marketplace ?? 'Ozon');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const pending = useRef<{ kind: 'receipt' | 'sale'; input: ReceiptInput | SaleInput; key: string; revenue?: number; expenses?: number } | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    let savedDate: string;
    try {
      if (!pending.current) {
        const form = new FormData(event.currentTarget);
        const cents = (name: string) => Math.round(Number(form.get(name)) * 100);
        const base = { productId: Number(product), date: String(form.get('date')),
          quantity: Number(form.get('quantity')), unitAmount: cents('amount') };
        const input = kind === 'receipt' ? base : { ...base, marketplace,
          commission: cents('commission'), logistics: cents('logistics'), advertising: cents('advertising') };
        pending.current = { kind, input, key: crypto.randomUUID(), ...(source && { revenue: cents('controlRevenue'), expenses: cents('controlExpenses') }) };
      }
      const request = pending.current;
      if (source) await applySource(source.id, { version: source.version, saleId: source.saleId, sale: request.input as SaleInput,
        revenue: request.revenue!, expenses: request.expenses! }, request.key);
      else if (correction) await correctOperation(request.kind, correction.id, request.input, request.key, demo);
      else await createOperation(request.kind, request.input, request.key, demo);
      savedDate = request.input.date;
      pending.current = null;
      setUncertain(false);
    } catch (e) {
      if (e instanceof OperationOutcomeUnknown) setUncertain(true);
      else if (!uncertain) pending.current = null;
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
      setBusy(false);
      return;
    }
    try { await onSaved(savedDate); }
    finally { setBusy(false); onClose(); }
  }
  return <Modal title={source ? 'Проведение источника · №' + source.id : correction ? 'Корректировка операции №' + correction.id : 'Новая операция'} onClose={onClose} closeDisabled={busy}>
    {source && <details><summary>Данные источника</summary><pre>{JSON.stringify(JSON.parse(source.payload), null, 2)}</pre></details>}
    <form className="operation-form" onSubmit={submit}>
      <fieldset disabled={busy || uncertain} className="operation-fields">
      {correction && <p>{products.find(p => p.id === correction.input.productId)?.name ?? 'Товар №' + correction.input.productId}</p>}
      {!correction && !source && <Select label="Тип операции" value={kind} onChange={value => setKind(value as 'receipt' | 'sale')}
        options={[{ value: 'receipt', label: 'Поступление' }, { value: 'sale', label: 'Продажа' }]}/>}
      {!correction && <Select label="Товар" value={product} onChange={setProduct} searchable
        options={products.map(p => ({ value: String(p.id), label: p.name + ' · ' + p.sku }))}/>}
      <div className="form-grid"><label>Дата<input name="date" type="date" defaultValue={correction?.input.date ?? source?.date ?? date} required/></label>
        <label>Количество<input name="quantity" type="number" min="1" max="100000" defaultValue={correction?.input.quantity ?? source?.sale.quantity ?? 1} required/></label></div>
      <label>Цена за единицу, ₽<input name="amount" type="number" min="0" max="1000000" step="0.01" defaultValue={correction ? correction.input.unitAmount / 100 :
        source && source.sale.revenue % source.sale.quantity === 0 ? source.sale.revenue / source.sale.quantity / 100 : undefined} required/></label>
      {kind === 'sale' && <>
        {!source && <Select label="Маркетплейс" value={marketplace} onChange={value => setMarketplace(value as Marketplace)}
          options={marketplaces.map(m => ({ value: m, label: m }))}/>}
        <div className="form-grid">{[['commission', 'Комиссия'], ['logistics', 'Логистика'], ['advertising', 'Реклама']].map(([key, label]) =>
          <label key={key}>{label}, ₽<input name={key} type="number" min="0" max="1000000" step="0.01" defaultValue={sale ? sale[key as 'commission' | 'logistics' | 'advertising'] / 100 : undefined} required/></label>)}</div>
      </>}
      {source && <><p className="muted">Товар, дата, количество и выручка проверяются по источнику. Расходы подтверждает оператор.</p>
        <label>Контрольная выручка, ₽<input name="controlRevenue" type="number" min="0" step="0.01" required/></label>
        <label>Контрольные расходы, ₽<input name="controlExpenses" type="number" min="0" step="0.01" required/></label></>}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {uncertain && <p className="muted">Повтор использует тот же ключ. Перед закрытием проверьте журнал, чтобы избежать дублирования.</p>}
      <button className="primary" type="submit" disabled={busy || !product}>
        {busy ? 'Сохранение…' : uncertain ? 'Повторить проверку' : 'Сохранить операцию'}
      </button>
    </form>
    {correction && <CorrectionHistory kind={correction.kind} id={correction.id}/>}
  </Modal>;
}

function CorrectionHistory({ kind, id }: Pick<Correction, 'kind' | 'id'>) {
  const history = useResource(useCallback(signal => getCorrectionHistory(kind, id, signal), [kind, id]));
  if (!history.data) return <ResourceStatus error={history.error} retry={history.retry}/>;
  if (!history.data.length) return <p className="muted">Корректировок пока нет.</p>;
  const describe = (json: string) => {
    const row = JSON.parse(json) as { date: string; quantity: number; unit_cost?: number; unit_price?: number; marketplace?: string; expenses?: { category: string; amount: number }[] };
    return `${dateLabel(row.date)} · ${row.quantity} ед. × ${money(row.unit_cost ?? row.unit_price ?? 0)}` +
      (row.marketplace ? ` · ${row.marketplace}` : '') + (row.expenses?.length ? ' · ' + row.expenses.map(e => e.category + ' ' + money(e.amount)).join(', ') : '');
  };
  return <section><h3>История корректировок</h3><div className="calculation-list">{history.data.map(h => <div key={h.id}>
    <span>{new Date(h.occurred_at).toLocaleString('ru-RU')} {h.actor && '· ' + h.actor}<small>Было: {describe(h.previous_data)}</small>
      <small>Стало: {describe(h.next_data)}</small></span></div>)}</div></section>;
}
