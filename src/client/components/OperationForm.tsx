import { useRef, useState, type FormEvent } from 'react';
import type { Product, ReceiptInput, SaleInput } from '../../shared/contracts.ts';
import { createOperation, OperationOutcomeUnknown } from '../data/client.ts';
import { Modal } from './ui.tsx';
import { Select } from './Select.tsx';
import { marketplaces, type Marketplace } from '../../shared/marketplaces.ts';

export function OperationForm({ products, date, onClose, onSaved, demo = false }: {
  products: Pick<Product, 'id' | 'sku' | 'name'>[]; date: string; onClose: () => void; onSaved: (date: string) => Promise<void>; demo?: boolean;
}) {
  const [kind, setKind] = useState<'receipt' | 'sale'>('receipt');
  const [product, setProduct] = useState(String(products[0]?.id ?? ''));
  const [marketplace, setMarketplace] = useState<Marketplace>('Ozon');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const pending = useRef<{ kind: 'receipt' | 'sale'; input: ReceiptInput | SaleInput; key: string } | null>(null);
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
        pending.current = { kind, input, key: crypto.randomUUID() };
      }
      const request = pending.current;
      await createOperation(request.kind, request.input, request.key, demo);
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
  return <Modal title="Новая операция" onClose={onClose} closeDisabled={busy}>
    <form className="operation-form" onSubmit={submit}>
      <fieldset disabled={busy || uncertain} className="operation-fields">
      <Select label="Тип операции" value={kind} onChange={value => setKind(value as 'receipt' | 'sale')}
        options={[{ value: 'receipt', label: 'Поступление' }, { value: 'sale', label: 'Продажа' }]}/>
      <Select label="Товар" value={product} onChange={setProduct} searchable
        options={products.map(p => ({ value: String(p.id), label: p.name + ' · ' + p.sku }))}/>
      <div className="form-grid"><label>Дата<input name="date" type="date" defaultValue={date} required/></label>
        <label>Количество<input name="quantity" type="number" min="1" max="100000" defaultValue="1" required/></label></div>
      <label>Цена за единицу, ₽<input name="amount" type="number" min="0" max="1000000" step="0.01" required/></label>
      {kind === 'sale' && <>
        <Select label="Маркетплейс" value={marketplace} onChange={value => setMarketplace(value as Marketplace)}
          options={marketplaces.map(m => ({ value: m, label: m }))}/>
        <div className="form-grid">{[['commission', 'Комиссия'], ['logistics', 'Логистика'], ['advertising', 'Реклама']].map(([key, label]) =>
          <label key={key}>{label}, ₽<input name={key} type="number" min="0" max="1000000" step="0.01" required/></label>)}</div>
      </>}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {uncertain && <p className="muted">Повтор использует тот же ключ. Перед закрытием проверьте журнал, чтобы избежать дублирования.</p>}
      <button className="primary" type="submit" disabled={busy || !product}>
        {busy ? 'Сохранение…' : uncertain ? 'Повторить проверку' : 'Сохранить операцию'}
      </button>
    </form>
  </Modal>;
}
