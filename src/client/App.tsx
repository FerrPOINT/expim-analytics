import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Dashboard, Period, SalesFilter } from '../shared/contracts.ts';
import { getDashboard } from './data/client.ts';
import { Icon } from './components/ui.tsx';
import { SaleDetail } from './components/SalesTable.tsx';
import { OperationForm } from './components/OperationForm.tsx';
import { ProductForm } from './components/ProductForm.tsx';
import { Overview } from './pages/Overview.tsx';
import { Operations } from './pages/Operations.tsx';
import { Inventory } from './pages/Inventory.tsx';

type View = 'overview' | 'operations' | 'inventory';
const views: Record<View, { label: string; title: string; description: string }> = {
  overview: { label: 'Обзор', title: 'Управленческий обзор', description: 'Финансовый результат и состояние товаров за выбранный период.' },
  operations: { label: 'Операции', title: 'Журнал операций', description: 'Продажи, поступления и детализация себестоимости.' },
  inventory: { label: 'Остатки', title: 'Товарные остатки', description: 'Доступные партии и их стоимость на конец периода.' }
};
export function App() {
  const [view, setView] = useState<View>('overview');
  const [data, setData] = useState<Dashboard>();
  const [period, setPeriod] = useState<Required<Period>>({ from: '', to: '' });
  const [draft, setDraft] = useState<Required<Period>>({ from: '', to: '' });
  const [error, setError] = useState('');
  const [periodError, setPeriodError] = useState('');
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'operation' | 'product' | number | null>(null);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [salesFilter, setSalesFilter] = useState<SalesFilter>({});
  const requestId = useRef(0);
  const lastRequest = useRef<Required<Period> | undefined>(undefined);
  async function load(next?: Required<Period>) {
    lastRequest.current = next;
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await getDashboard(next);
      if (id !== requestId.current) return false;
      const today = new Date().toISOString().slice(0, 10);
      const selected = next ?? { from: result.bounds.first ?? today, to: result.bounds.last ?? today };
      setData(result); setPeriod(selected); setDraft(selected); setError('');
      return true;
    } catch (e) {
      if (id === requestId.current) setError(e instanceof Error ? e.message : 'Не удалось загрузить отчёт');
      return false;
    } finally { if (id === requestId.current) setLoading(false); }
  }
  useEffect(() => { void load(); return () => { requestId.current++; }; }, []);
  function apply(event: FormEvent) {
    event.preventDefault(); setNotice('');
    if (draft.from > draft.to) { setPeriodError('Начало периода позже окончания'); return; }
    setPeriodError('');
    void load(draft);
  }
  function drill(filter: SalesFilter) {
    setSalesFilter(filter); setView('operations'); setNotice('');
  }
  async function saved(date: string) {
    setRevision(n => n + 1);
    const next = { from: date < period.from ? date : period.from, to: date > period.to ? date : period.to };
    const refreshed = await load(next);
    setNotice(refreshed ? 'Операция сохранена. Показатели пересчитаны.' : 'Операция сохранена. Не удалось обновить отчёт.');
  }
  async function productSaved() {
    const refreshed = await load(period);
    setNotice(refreshed ? 'Товар сохранён.' : 'Товар сохранён. Не удалось обновить отчёт.');
  }
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">E</div><div><strong>EXPIM</strong><small>Business analytics</small></div></div>
      <div className="nav-heading">РАБОЧЕЕ ПРОСТРАНСТВО</div>
      <nav aria-label="Основная навигация">{(Object.keys(views) as View[]).map(key =>
        <button key={key} className={'nav-item ' + (view === key ? 'active' : '')} aria-current={view === key ? 'page' : undefined}
          onClick={() => { if (key === 'operations') setSalesFilter({}); setView(key); setNotice(''); }}><Icon name={key}/>{views[key].label}</button>)}</nav>
      <div className="sidebar-footer"><span className="status-dot"/><div><strong>EXPIM Analytics</strong><small>Рабочее пространство</small></div></div>
    </aside>
    <main>
      <header className="topbar"><div className="breadcrumb">Аналитика <span>/</span> <b>{views[view].label}</b></div>
        <div className="topbar-actions"><button className="secondary" disabled={!data} onClick={() => setModal('product')}><Icon name="plus"/>Добавить товар</button>
        <button className="primary" disabled={!data?.byProduct.length} onClick={() => setModal('operation')}><Icon name="plus"/>Добавить операцию</button></div></header>
      <div className="content">
        <div className="page-heading"><span className="eyebrow">УПРАВЛЕНЧЕСКАЯ АНАЛИТИКА</span>
          <h1>{views[view].title}</h1><p>{views[view].description}</p></div>
        {data?.dataMode === 'example' && <div className="notice" role="status">Учебные данные из задания. Изменения хранятся временно.</div>}
        <form className="period" onSubmit={apply}><Icon name="calendar"/>
          <label>С <input type="date" required value={draft.from} aria-invalid={!!periodError} onChange={e => { setPeriodError(''); setDraft({ ...draft, from: e.target.value }); }}/></label>
          <span>—</span><label>По <input type="date" required value={draft.to} aria-invalid={!!periodError} onChange={e => { setPeriodError(''); setDraft({ ...draft, to: e.target.value }); }}/></label>
          <button className="secondary" disabled={loading}>Применить</button>
        </form>
        {periodError && <div className="error" role="alert">{periodError}</div>}
        {error && <div className="error" role="alert">{error}{data && ' Показаны предыдущие данные.'} <button className="text-button" onClick={() => void load(lastRequest.current)}>Повторить</button></div>}
        {notice && <div className="notice" role="status">{notice}</div>}
        {!data && loading && <p className="empty" role="status">Загрузка отчёта…</p>}
        {data && !data.byProduct.length && <section className="panel"><h2>Каталог пуст</h2>
          <p>Добавьте первый товар, затем внесите поступления и продажи.</p>
          <button className="primary" onClick={() => setModal('product')}>Добавить первый товар</button></section>}
        {data && !!data.byProduct.length && <div className="view" aria-busy={loading}>
          {view === 'overview' && <Overview data={data} onSale={setModal} onDrill={drill}/>}
          {view === 'operations' && <Operations key={period.from + period.to + revision} period={period} filter={salesFilter}
            products={data.byProduct} onFilter={setSalesFilter} onSale={setModal}/>}
          {view === 'inventory' && <Inventory key={period.to + revision} to={period.to}/>}
        </div>}
      </div>
    </main>
    {modal === 'operation' && data && <OperationForm products={data.byProduct} date={period.to} onClose={() => setModal(null)} onSaved={saved}/>}
    {modal === 'product' && <ProductForm onClose={() => setModal(null)} onSaved={productSaved}/>}
    {typeof modal === 'number' && <SaleDetail key={modal} id={modal} onClose={() => setModal(null)}/>}
  </div>;
}
