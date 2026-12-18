import { useEffect, useId, useRef, type ReactNode } from 'react';

const paths: Record<string, ReactNode> = {
  overview: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  operations: <path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>,
  inventory: <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 5v9l9 5 9-5V8M12 13v9"/>,
  sources: <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>,
  profit: <path d="m3 17 6-6 4 4 8-10m-6 0h6v6"/>,
  revenue: <><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18m-5 6h3"/></>,
  expenses: <><ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v5c0 2 3 3 6 3m6-8v4"/><ellipse cx="16" cy="15" rx="5" ry="3"/><path d="M11 15v4c0 4 10 4 10 0v-4"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></>,
  arrow: <path d="m9 6 6 6-6 6"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>
};
export function Icon({ name }: { name: string }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
export const money = (kopecks: number) => new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', maximumFractionDigits: kopecks % 100 ? 2 : 0
}).format(kopecks / 100);
export const percent = (value: number | null) => value === null ? '—' : value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';
export const dateLabel = (value: string) => value.split('-').reverse().join('.');
export function localToday() {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export const categoryName = { commission: 'Комиссия', logistics: 'Логистика', advertising: 'Реклама' };
export const pageSize = 50;

export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

export function Pagination({ offset, total, onChange }: { offset: number; total: number; onChange: (offset: number) => void }) {
  if (total <= pageSize) return null;
  return <div className="pagination">
    <button className="secondary" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - pageSize))}>Назад</button>
    <span>{offset + 1}–{Math.min(offset + pageSize, total)} из {total}</span>
    <button className="secondary" disabled={offset + pageSize >= total} onClick={() => onChange(offset + pageSize)}>Далее</button>
  </div>;
}

export function Modal({ title, children, onClose, closeDisabled = false }: {
  title: string; children: ReactNode; onClose: () => void; closeDisabled?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); if (!closeDisabled) onClose(); }} onClick={e => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!closeDisabled && (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)) onClose();
  }}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2><button className="icon-button" disabled={closeDisabled} onClick={onClose} aria-label="Закрыть"><Icon name="close"/></button></div>
    {children}
  </dialog>;
}
