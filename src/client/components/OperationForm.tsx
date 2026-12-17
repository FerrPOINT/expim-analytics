import { useState, type FormEvent } from 'react';
import type { Product } from '../../shared/contracts.ts';
import { createOperation } from '../api/client.ts';
import { Modal } from './ui.tsx';

export function OperationForm({ products, date, onClose, onSaved }: {
  products: Pick<Product, 'id' | 'name'>[]; date: string; onClose: () => void; onSaved: (date: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<'receipt' | 'sale'>('receipt');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const cents = (name: string) => Math.round(Number(form.get(name)) * 100);
    const base = { productId: Number(form.get('product')), date: String(form.get('date')),
      quantity: Number(form.get('quantity')), unitAmount: cents('amount') };
    setBusy(true); setError('');
    try {
      if (kind === 'receipt') await createOperation(kind, base);
      else await createOperation(kind, { ...base, marketplace: form.get('marketplace') as 'Ozon' | 'Wildberries',
        commission: cents('commission'), logistics: cents('logistics'), advertising: cents('advertising') });
      await onSaved(base.date);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Ошибка сохранения'); }
    finally { setBusy(false); }
  }
  return <Modal title="Новая операция" onClose={() => { if (!busy) onClose(); }}>
    <form className="operation-form" onSubmit={submit}>
      <label>Тип операции<select value={kind} onChange={e => setKind(e.target.value as 'receipt' | 'sale')}>
        <option value="receipt">Поступление</option><option value="sale">Продажа</option></select></label>
      <label>Товар<select name="product" required>{products.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
      <div className="form-grid"><label>Дата<input name="date" type="date" defaultValue={date} required/></label>
        <label>Количество<input name="quantity" type="number" min="1" max="100000" defaultValue="1" required/></label></div>
      <label>Цена за единицу, ₽<input name="amount" type="number" min="0" max="1000000" step="0.01" required/></label>
      {kind === 'sale' && <>
        <label>Маркетплейс<select name="marketplace"><option>Ozon</option><option>Wildberries</option></select></label>
        <div className="form-grid">{[['commission', 'Комиссия'], ['logistics', 'Логистика'], ['advertising', 'Реклама']].map(([key, label]) =>
          <label key={key}>{label}, ₽<input name={key} type="number" min="0" max="1000000" step="0.01" defaultValue="0" required/></label>)}</div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить операцию'}</button>
    </form>
  </Modal>;
}
