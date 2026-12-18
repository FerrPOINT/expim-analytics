import { useRef, useState, type FormEvent } from 'react';
import type { Sale } from '../../shared/contracts.ts';
import { createReturn, OperationOutcomeUnknown } from '../data/client.ts';
import { localToday, Modal } from './ui.tsx';

export function ReturnForm({ sale, available, demo, onClose, onSaved }: { sale: Sale; available: number; demo: boolean; onClose: () => void; onSaved: (date: string) => Promise<void> }) {
  const pending = useRef<{ saleId: number; date: string; quantity: number; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!pending.current) {
      const form = new FormData(event.currentTarget);
      pending.current = { saleId: sale.id, date: String(form.get('date')), quantity: Number(form.get('quantity')), key: crypto.randomUUID() };
    }
    setBusy(true); setError('');
    const { key, ...input } = pending.current;
    try { await createReturn(input, key, demo); }
    catch (e) {
      setUncertain(e instanceof OperationOutcomeUnknown);
      if (!(e instanceof OperationOutcomeUnknown)) pending.current = null;
      setError(e instanceof Error ? e.message : 'Не удалось сохранить возврат');
      setBusy(false); return;
    }
    try { await onSaved(input.date); } finally { setBusy(false); onClose(); }
  }
  return <Modal title={'Возврат по продаже №' + sale.id} onClose={onClose} closeDisabled={busy}>
    <form className="operation-form" onSubmit={submit}>
      <p>{sale.product} · {sale.marketplace}. Товар вернётся в запас по стоимости исходных партий. Расходы площадки не возмещаются автоматически.</p>
      <fieldset className="operation-fields" disabled={busy || uncertain}>
        <label>Дата возврата<input name="date" type="date" min={sale.date} defaultValue={localToday()} required/></label>
        <label>Количество<input name="quantity" type="number" min="1" max={available} defaultValue="1" required/></label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{uncertain ? 'Повторить проверку' : 'Сохранить возврат'}</button>
    </form>
  </Modal>;
}
