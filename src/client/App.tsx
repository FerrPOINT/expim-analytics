import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import type { Dashboard, Period, Sale, SalesFilter } from '../shared/contracts.ts';
import { discardPending, getDashboard, pendingWrite, recoverPending, resetDemo } from './data/client.ts';
import { Icon, localToday } from './components/ui.tsx';
import { SaleDetail } from './components/SalesTable.tsx';
import { OperationForm, type Correction } from './components/OperationForm.tsx';
import { ProductForm } from './components/ProductForm.tsx';
import { PeriodClosure } from './components/PeriodClosure.tsx';
import { Catalog } from './components/Catalog.tsx';
import { ReturnForm } from './components/ReturnForm.tsx';
import { Overview } from './pages/Overview.tsx';
import { Operations } from './pages/Operations.tsx';
import { Inventory } from './pages/Inventory.tsx';
import { Sources } from './pages/Sources.tsx';
import { periodUrl, readPeriod, readRoute, routeHash, type DateRange, type View } from './navigation.ts';

const views: Record<View, { label: string; title: string; description: string }> = {
  overview: { label: 'Обзор', title: 'Управленческий обзор', description: 'Финансовый результат и состояние товаров за выбранный период.' },
  operations: { label: 'Операции', title: 'Журнал операций', description: 'Продажи, поступления и детализация себестоимости.' },
  inventory: { label: 'Остатки', title: 'Товарные остатки', description: 'Доступные партии и их стоимость на выбранную дату.' }
  , sources: { label: 'Импорт', title: 'Импорт и сверка', description: 'Версии данных маркетплейсов и контрольные суммы.' }
};
export function App() {
  const [route, setRoute] = useState(() => readRoute(window.location.hash));
  const { view, filter: salesFilter } = route;
  const [data, setData] = useState<Dashboard>();
  const [period, setPeriod] = useState<Required<Period>>({ from: '', to: '' });
  const [draft, setDraft] = useState<Required<Period>>({ from: '', to: '' });
  const [error, setError] = useState('');
  const [periodError, setPeriodError] = useState('');
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'operation' | 'product' | 'catalog' | 'closure' | 'return' | number | null>(null);
  const [correction, setCorrection] = useState<Correction | null>(null);
  const [returnSale, setReturnSale] = useState<{ sale: Sale; available: number } | null>(null);
  function correct(value: Correction) { setCorrection(value); setModal('operation'); }
  const [pending, setPending] = useState(() => !!pendingWrite());
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousView = useRef(view);
  const requestId = useRef(0);
  const lastRequest = useRef<Required<Period> | undefined>(undefined);
  const appliedRange = useRef<DateRange | undefined>(undefined);
  const defaultRange = useRef<DateRange | undefined>(undefined);
  const pendingRange = useRef<string | null>(null);
  const rangeKey = (range: DateRange) => range.from + '/' + range.to;
  useEffect(() => {
    const sync = () => setPending(!!pendingWrite());
    window.addEventListener('expim-pending', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('expim-pending', sync); window.removeEventListener('storage', sync); };
  }, []);
  async function load(next?: Required<Period>) {
    lastRequest.current = next;
    pendingRange.current = next ? rangeKey(next) : 'default';
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await getDashboard(next);
      if (id !== requestId.current) return false;
      const today = localToday();
      defaultRange.current = { from: result.bounds.first ?? today, to: result.bounds.last ?? today };
      const selected = next ?? defaultRange.current;
      appliedRange.current = selected;
      setData(result); setPeriod(selected); setDraft(selected); setError('');
      return true;
    } catch (e) {
      if (id === requestId.current) setError(e instanceof Error ? e.message : 'Не удалось загрузить отчёт');
      return false;
    } finally { if (id === requestId.current) { setLoading(false); pendingRange.current = null; } }
  }
  useEffect(() => { void load(readPeriod(window.location.search)); return () => { requestId.current++; }; }, []);
  useEffect(() => {
    const sync = () => {
      setRoute(readRoute(window.location.hash)); setNotice('');
      const range = readPeriod(window.location.search) ?? defaultRange.current;
      if (range && (pendingRange.current
        ? pendingRange.current !== rangeKey(range)
        : !appliedRange.current || rangeKey(range) !== rangeKey(appliedRange.current))) void load(range);
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);
  useEffect(() => {
    document.title = views[view].title + ' — EXPIM';
    if (previousView.current !== view) {
      heading.current?.focus();
      previousView.current = view;
    }
  }, [view]);
  function navigate(next: View, filter: SalesFilter = {}) {
    const hash = routeHash(next, filter);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    setRoute({ view: next, filter });
    setNotice('');
  }
  function follow(event: MouseEvent<HTMLAnchorElement>, next: View) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(next);
  }
  function apply(event: FormEvent) {
    event.preventDefault(); setNotice('');
    const next = view === 'inventory' && draft.from > draft.to ? { from: draft.to, to: draft.to } : draft;
    if (next.from > next.to) { setPeriodError('Начало периода позже окончания'); return; }
    setPeriodError('');
    void load(next).then(ok => { if (ok) window.history.pushState(null, '', periodUrl(next)); });
  }
  function drill(filter: SalesFilter) {
    navigate('operations', filter);
  }
  async function saved(date: string) {
    setRevision(n => n + 1);
    const next = { from: date < period.from ? date : period.from, to: date > period.to ? date : period.to };
    const refreshed = await load(next);
    if (refreshed && readPeriod(window.location.search)) window.history.replaceState(null, '', periodUrl(next));
    setNotice(refreshed ? 'Операция сохранена. Показатели пересчитаны.' : 'Операция сохранена. Не удалось обновить отчёт.');
  }
  async function refreshSaved(message = 'Товар сохранён.') {
    const refreshed = await load(period);
    setNotice(refreshed ? message : message + ' Не удалось обновить отчёт.');
  }
  async function recover() {
    setRecovering(true);
    try {
      await recoverPending();
      setRevision(n => n + 1);
      const refreshed = await load(period);
      setNotice(refreshed ? 'Результат запроса подтверждён.' : 'Результат подтверждён. Не удалось обновить отчёт.');
    }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Не удалось проверить запрос'); }
    finally { setRecovering(false); }
  }
  async function reset() {
    if (pending || !window.confirm('Начать новое демо? Изменения текущей сессии будут удалены.')) return;
    try { await resetDemo(); setError(''); await load(); }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Не удалось сбросить демо'); }
  }
  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href={routeHash('overview')} aria-label="EXPIM — перейти к обзору"
        onClick={event => follow(event, 'overview')}>
        <span className="brand-mark" aria-hidden="true">E</span><span><strong>EXPIM</strong><small>Business analytics</small></span>
      </a>
      <div className="nav-heading">РАБОЧЕЕ ПРОСТРАНСТВО</div>
      <nav aria-label="Основная навигация">{(Object.keys(views) as View[]).filter(key => key !== 'sources' || data?.dataMode === 'local').map(key =>
        <a key={key} href={routeHash(key)} className={'nav-item ' + (view === key ? 'active' : '')} aria-current={view === key ? 'page' : undefined}
          onClick={event => follow(event, key)}><Icon name={key}/>{views[key].label}</a>)}</nav>
      <div className="sidebar-footer"><span className="status-dot"/><div><strong>EXPIM Analytics</strong><small>Рабочее пространство</small></div></div>
    </aside>
    <main>
      <header className="topbar"><div className="breadcrumb">Аналитика <span>/</span> <b>{views[view].label}</b></div>
        <div className="topbar-actions">
          <button className="secondary" disabled={!data || pending} onClick={() => setModal('catalog')}>Каталог</button>
          <button className="secondary" disabled={!data || pending} onClick={() => setModal('closure')}>Закрыть период</button>
          <button className="secondary" disabled={!data || pending} onClick={() => setModal('product')}><Icon name="plus"/>Добавить товар</button>
          <button className="primary" disabled={!data?.byProduct.length || pending} onClick={() => setModal('operation')}><Icon name="plus"/>Добавить операцию</button></div></header>
      <div className="content">
        <div className="page-heading"><span className="eyebrow">УПРАВЛЕНЧЕСКАЯ АНАЛИТИКА</span>
          <h1 ref={heading} tabIndex={-1}>{views[view].title}</h1><p>{views[view].description}</p></div>
        {(data?.dataMode === 'example' || data?.dataMode === 'demo') && <div className="example-note" role="status">Учебные данные из задания. Изменения хранятся временно.</div>}
        {(data?.dataMode === 'demo' || error.includes('Демо-сессия')) &&
          <button className="text-button" disabled={pending} onClick={() => void reset()}>Начать новое демо</button>}
        {data?.closedThrough && <p className="period-hint">Период закрыт по {data.closedThrough} включительно.</p>}
        {pending && !modal && <div className="error" role="alert">Есть запрос с неизвестным результатом. Проверьте его перед новой записью.{' '}
          <details><summary>Данные запроса</summary><pre>{JSON.stringify(pendingWrite()?.input, null, 2)}</pre></details>
          <button className="text-button" disabled={recovering} onClick={() => void recover()}>Проверить запрос</button>{' '}
          <button className="text-button" disabled={recovering} onClick={() => {
            if (window.confirm('Удалить сохранённый запрос? Сначала убедитесь, что операция отсутствует в журнале.')) discardPending();
          }}>Удалить сохранённый запрос</button></div>}
        {view !== 'sources' && <form className="period" aria-label={view === 'inventory' ? 'Дата остатков' : 'Период отчёта'} onSubmit={apply}><Icon name="calendar"/>
          {view !== 'inventory' && <><label>С <input type="date" required value={draft.from} aria-invalid={!!periodError} onChange={e => { setPeriodError(''); setDraft({ ...draft, from: e.target.value }); }}/></label>
          <span>—</span></>}<label>{view === 'inventory' ? 'На дату' : 'По'} <input type="date" required value={draft.to} aria-invalid={!!periodError} onChange={e => { setPeriodError(''); setDraft({ ...draft, to: e.target.value }); }}/></label>
          <button className="secondary" disabled={loading}>Применить</button>
        </form>}
        {view !== 'sources' && data && (draft.from !== period.from || draft.to !== period.to) && <p className="period-hint">
          {view === 'inventory' ? 'Показаны остатки на ' + period.to.split('-').reverse().join('.')
            : 'Показан период ' + period.from.split('-').reverse().join('.') + ' — ' + period.to.split('-').reverse().join('.')}. Примените даты для обновления.
        </p>}
        {periodError && <div className="error" role="alert">{periodError}</div>}
        {error && <div className="error" role="alert">{error}{data && ' Показаны предыдущие данные.'} <button className="text-button" onClick={() => void load(lastRequest.current)}>Повторить</button></div>}
        {notice && <div className="notice" role="status">{notice}</div>}
        {!data && loading && <p className="empty" role="status">Загрузка отчёта…</p>}
        {view === 'sources' && data && (data.dataMode === 'local' ? <Sources products={data.byProduct} onOperationSaved={saved}/> : <p className="empty">Импорт недоступен в демо.</p>)}
        {data && !data.byProduct.length && <section className="panel"><h2>Каталог пуст</h2>
          <p>Добавьте первый товар, затем внесите поступления и продажи.</p>
          <button className="primary" onClick={() => setModal('product')}>Добавить первый товар</button></section>}
        {view !== 'sources' && data && !!data.byProduct.length && <div className="view" aria-busy={loading}>
          {view === 'overview' && <Overview data={data} onSale={setModal} onDrill={drill}/>}
          {view === 'operations' && <Operations key={period.from + period.to + revision} period={period} filter={salesFilter}
            products={data.byProduct} onFilter={filter => navigate('operations', filter)} onSale={setModal}
            onReceipt={r => correct({ id: r.id, kind: 'receipt', input: { productId: r.product_id, date: r.date,
              quantity: r.quantity, unitAmount: r.unit_cost } })}/>}
          {view === 'inventory' && <Inventory key={period.to + revision} to={period.to}/>}
        </div>}
      </div>
    </main>
    {modal === 'operation' && data && <OperationForm products={data.byProduct} date={localToday()} correction={correction ?? undefined}
      demo={data.dataMode === 'demo'} onClose={() => { setModal(null); setCorrection(null); }} onSaved={saved}/>}
    {modal === 'product' && <ProductForm demo={data?.dataMode === 'demo'} onClose={() => setModal(null)} onSaved={refreshSaved}/>}
    {modal === 'catalog' && data && <Catalog products={data.byProduct} demo={data.dataMode === 'demo'} onClose={() => setModal(null)}
      onSaved={() => refreshSaved('Привязки сохранены.')}/>}
    {modal === 'closure' && data && <PeriodClosure demo={data.dataMode === 'demo'} onClose={() => setModal(null)}
      onSaved={() => refreshSaved('Период закрыт.')}/>}
    {modal === 'return' && returnSale && <ReturnForm sale={returnSale.sale} available={returnSale.available} demo={data?.dataMode === 'demo'}
      onClose={() => { setModal(null); setReturnSale(null); }} onSaved={saved}/>}
    {typeof modal === 'number' && <SaleDetail key={modal} id={modal} onClose={() => setModal(null)} onCorrect={correct}
      onReturn={(sale, available) => { setReturnSale({ sale, available }); setModal('return'); }}/>}
  </div>;
}
