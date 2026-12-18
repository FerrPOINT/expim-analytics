import { useRef, useState, type FormEvent } from 'react';
import type { MappingInput, Product } from '../../shared/contracts.ts';
import { OperationOutcomeUnknown, saveMappings } from '../data/client.ts';
import { Modal } from './ui.tsx';

export function Catalog({ products, demo, onClose, onSaved }: {
  products: Product[]; demo: boolean; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<Product | null>(null);
  if (selected) return <MappingForm product={selected} demo={demo} onClose={() => setSelected(null)} onSaved={onSaved}/>;
  return <Modal title="Каталог товаров" onClose={onClose}>
    <div className="calculation-list">{products.map(p => <div key={p.id}>
      <span>{p.name} · {p.sku}<small>Ozon: {p.ozonId ?? '—'} · Wildberries: {p.wildberriesId ?? '—'}</small></span>
      <button className="text-button" onClick={() => setSelected(p)}>Изменить</button>
    </div>)}</div>
  </Modal>;
}

function MappingForm({ product, demo, onClose, onSaved }: {
  product: Product; demo: boolean; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const pending = useRef<{ input: MappingInput; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!pending.current) {
      const form = new FormData(event.currentTarget);
      const value = (key: string) => String(form.get(key) ?? '').trim() || null;
      pending.current = { input: { ozonId: value('ozon'), wildberriesId: value('wb') }, key: crypto.randomUUID() };
    }
    setBusy(true); setError('');
    try {
      await saveMappings(product.id, pending.current.input, pending.current.key, demo);
      await onSaved(); onClose();
    } catch (e) {
      setUncertain(e instanceof OperationOutcomeUnknown);
      if (!(e instanceof OperationOutcomeUnknown)) pending.current = null;
      setError(e instanceof Error ? e.message : 'Не удалось сохранить привязки');
    } finally { setBusy(false); }
  }
  return <Modal title={'Привязки · ' + product.sku} onClose={onClose} closeDisabled={busy}>
    <form className="operation-form" onSubmit={submit}>
      <fieldset className="operation-fields" disabled={busy || uncertain}>
        <label>ID Ozon<input name="ozon" maxLength={100} defaultValue={product.ozonId ?? ''}/></label>
        <label>ID Wildberries<input name="wb" maxLength={100} defaultValue={product.wildberriesId ?? ''}/></label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{uncertain ? 'Повторить проверку' : 'Сохранить привязки'}</button>
    </form>
  </Modal>;
}
