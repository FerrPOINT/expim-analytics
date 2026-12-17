import { useState, type FormEvent } from 'react';
import type { Product } from '../../shared/contracts.ts';
import { createOperation } from '../api/client.ts';
import { Modal } from './ui.tsx';
import { Select } from './Select.tsx';
import { marketplaces, type Marketplace } from '../../shared/marketplaces.ts';

export function OperationForm({ products, date, onClose, onSaved }: {
  products: Pick<Product, 'id' | 'name'>[]; date: string; onClose: () => void; onSaved: (date: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<'receipt' | 'sale'>('receipt');
  const [product, setProduct] = useState(String(products[0]?.id ?? ''));
  const [marketplace, setMarketplace] = useState<Marketplace>('Ozon');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const cents = (name: string) => Math.round(Number(form.get(name)) * 100);
    const base = { productId: Number(product), date: String(form.get('date')),
      quantity: Number(form.get('quantity')), unitAmount: cents('amount') };
    setBusy(true); setError('');
    try {
      if (kind === 'receipt') await createOperation(kind, base);
      else await createOperation(kind, { ...base, marketplace,
        commission: cents('commission'), logistics: cents('logistics'), advertising: cents('advertising') });
      await onSaved(base.date);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Ошибка сохранения'); }
    finally { setBusy(false); }
  }
  return <Modal title="Новая операция" onClose={() => { if (!busy) onClose(); }}>
    <form className="operation-form" onSubmit={submit}>
      <Select label="Тип операции" value={kind} onChange={value => setKind(value as 'receipt' | 'sale')}
        options={[{ value: 'receipt', label: 'Поступление' }, { value: 'sale', label: 'Продажа' }]}/>
      <Select label="Товар" value={product} onChange={setProduct}
        options={products.map(p => ({ value: String(p.id), label: p.name }))}/>
      <div className="form-grid"><label>Дата<input name="date" type="date" defaultValue={date} required/></label>
        <label>Количество<input name="quantity" type="number" min="1" max="100000" defaultValue="1" required/></label></div>
      <label>Цена за единицу, ₽<input name="amount" type="number" min="0" max="1000000" step="0.01" required/></label>
      {kind === 'sale' && <>
        <Select label="Маркетплейс" value={marketplace} onChange={value => setMarketplace(value as Marketplace)}
          options={marketplaces.map(m => ({ value: m, label: m }))}/>
        <div className="form-grid">{[['commission', 'Комиссия'], ['logistics', 'Логистика'], ['advertising', 'Реклама']].map(([key, label]) =>
          <label key={key}>{label}, ₽<input name={key} type="number" min="0" max="1000000" step="0.01" defaultValue="0" required/></label>)}</div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy || !product}>{busy ? 'Сохранение…' : 'Сохранить операцию'}</button>
    </form>
  </Modal>;
}
