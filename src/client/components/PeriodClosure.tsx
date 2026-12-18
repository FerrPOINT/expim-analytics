import { useRef, useState, type FormEvent } from 'react';
import { closeAccountingPeriod, OperationOutcomeUnknown } from '../data/client.ts';
import { Modal } from './ui.tsx';

export function PeriodClosure({ demo, onClose, onSaved }: { demo: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const pending = useRef<{ through: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!pending.current) pending.current = { through: String(new FormData(event.currentTarget).get('through')), key: crypto.randomUUID() };
    setBusy(true); setError('');
    try {
      await closeAccountingPeriod(pending.current.through, pending.current.key, demo);
      await onSaved(); onClose();
    } catch (e) {
      setUncertain(e instanceof OperationOutcomeUnknown);
      if (!(e instanceof OperationOutcomeUnknown)) pending.current = null;
      setError(e instanceof Error ? e.message : 'Не удалось закрыть период');
    } finally { setBusy(false); }
  }
  return <Modal title="Закрыть период" onClose={onClose} closeDisabled={busy}>
    <form className="operation-form" onSubmit={submit}>
      <p>Операции по выбранную дату включительно больше нельзя будет добавлять. Закрытие необратимо.</p>
      <label>Закрыть по дату<input type="date" name="through" required disabled={uncertain}/></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{uncertain ? 'Повторить проверку' : 'Подтвердить закрытие'}</button>
    </form>
  </Modal>;
}
