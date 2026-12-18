import { useRef, useState, type FormEvent } from 'react';
import type { ProductInput } from '../../shared/contracts.ts';
import { createProduct, OperationOutcomeUnknown } from '../data/client.ts';
import { Modal } from './ui.tsx';

export function ProductForm({ onClose, onSaved, demo = false }: { onClose: () => void; onSaved: () => Promise<void>; demo?: boolean }) {
  const pending = useRef<{ input: ProductInput; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (!pending.current) {
        const form = new FormData(event.currentTarget);
        const value = (key: string) => String(form.get(key) ?? '').trim();
        pending.current = { input: { sku: value('sku'), name: value('name'),
          ...(value('ozonId') && { ozonId: value('ozonId') }),
          ...(value('wildberriesId') && { wildberriesId: value('wildberriesId') }) }, key: crypto.randomUUID() };
      }
      await createProduct(pending.current.input, pending.current.key, demo);
    } catch (e) {
      if (e instanceof OperationOutcomeUnknown) setUncertain(true);
      else if (!uncertain) pending.current = null;
      setError(e instanceof Error ? e.message : 'Не удалось сохранить товар');
      setBusy(false);
      return;
    }
    try { await onSaved(); } finally { setBusy(false); onClose(); }
  }
  return <Modal title="Новый товар" onClose={onClose} closeDisabled={busy}>
    <form className="operation-form" onSubmit={submit}>
      <fieldset disabled={busy || uncertain} className="operation-fields">
        <label>Название<input name="name" required maxLength={200}/></label>
        <label>Внутренний SKU<input name="sku" required maxLength={80}/></label>
        <label>ID на Ozon (необязательно)<input name="ozonId" maxLength={100}/></label>
        <label>ID на Wildberries (необязательно)<input name="wildberriesId" maxLength={100}/></label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {uncertain && <p className="muted">Повтор использует тот же ключ. Перед закрытием проверьте каталог.</p>}
      <button className="primary" type="submit" disabled={busy}>
        {busy ? 'Сохранение…' : uncertain ? 'Повторить проверку' : 'Сохранить товар'}
      </button>
    </form>
  </Modal>;
}
