import type { Dashboard, SalesFilter } from '../../shared/contracts.ts';
import { categoryName, Icon, money, percent, TableScroll } from '../components/ui.tsx';
import { SalesTable } from '../components/SalesTable.tsx';

export function Overview({ data, onSale, onDrill }: { data: Dashboard; onSale: (id: number) => void; onDrill: (filter: SalesFilter) => void }) {
  const { totals: t } = data;
  const cards = [
    { label: 'Прибыль', value: money(t.profit), note: 'Маржинальность ' + percent(t.margin), icon: 'profit', tone: 'teal' },
    { label: 'Выручка', value: money(t.revenue), note: t.quantity + ' ед. с учётом возвратов', icon: 'revenue', tone: 'blue' },
    { label: 'Расходы', value: money(t.expenses), note: 'Без себестоимости', icon: 'expenses', tone: 'gold' },
    { label: 'Стоимость остатков', value: money(data.stockValue), note: 'На конец периода', icon: 'inventory', tone: 'violet' }
  ];
  const soldProducts = data.byProduct.filter(p => p.quantity !== 0 || p.profit !== 0).sort((a, b) => b.profit - a.profit);
  const max = Math.max(1, ...soldProducts.map(p => Math.abs(p.profit)));
  const categories = (Object.keys(categoryName) as (keyof typeof categoryName)[]).map((key, index) => ({
    key, label: categoryName[key], amount: data.expenseCategories.find(c => c.category === key)?.amount ?? 0,
    color: ['#218b83', '#5276c5', '#d2a04b'][index]
  }));
  let end = 0;
  const gradient = categories.map(c => {
    const start = end;
    end += t.expenses ? c.amount / t.expenses * 100 : 0;
    return c.color + ' ' + start + '% ' + end + '%';
  }).join(',');
  return <>
    <section className="kpi-grid" aria-label="Основные показатели">
      {cards.map(c => <article className={'kpi-card ' + c.tone} key={c.label}>
        <div className="kpi-label"><span className="kpi-icon"><Icon name={c.icon}/></span>{c.label}</div>
        <strong className="kpi-value">{c.value}</strong><span className="muted">{c.note}</span>
      </article>)}
    </section>
    <div className="chart-grid">
      <section className="panel"><div className="section-heading"><div><span className="eyebrow">ЭФФЕКТИВНОСТЬ</span><h2>Прибыль по товарам</h2></div></div>
        {soldProducts.length ? <div className="product-bars">{soldProducts.map(p => <div className="product-bar" key={p.id}>
          <div className="bar-caption"><button className="text-button" onClick={() => onDrill({ productId: p.id })}>{p.name}</button><b>{money(p.profit)}</b></div>
          <div className="bar-track"><div className={p.profit < 0 ? 'bar-fill loss' : 'bar-fill'} style={{ width: Math.abs(p.profit) / max * 100 + '%' }}/></div>
          <small className="muted">Маржа {percent(p.margin)}</small>
        </div>)}</div> : <p className="empty">Продаж по товарам за выбранный период нет.</p>}
      </section>
      <section className="panel"><div className="section-heading"><div><span className="eyebrow">СТРУКТУРА</span><h2>Расходы</h2></div></div>
        {data.expenseCategories.length ? <div className="expense-chart">
          <div className="donut" style={{ background: t.expenses ? 'conic-gradient(' + gradient + ')' : '#e5e9ef' }}>
            <div><small>Всего</small><strong>{money(t.expenses)}</strong></div>
          </div>
          <div className="legend">{categories.map(c => <div key={c.key}><i style={{ background: c.color }}/><button className="text-button" onClick={() => onDrill({ expenseCategory: c.key })}>{c.label}</button><b>{money(c.amount)}</b></div>)}</div>
        </div> : <p className="empty">Расходов за выбранный период нет.</p>}
      </section>
    </div>
    <section className="panel"><div className="section-heading"><div><span className="eyebrow">КАНАЛЫ ПРОДАЖ</span><h2>Маркетплейсы</h2></div></div>
      {data.byMarketplace.length ? <TableScroll label="Таблица маркетплейсов"><table><thead><tr><th>Площадка</th><th>Выручка</th><th>Расходы</th><th>Прибыль</th><th>Маржа</th></tr></thead>
        <tbody>{data.byMarketplace.map(p => <tr key={p.name}><td data-label="Площадка"><button className={'badge ' + (p.name === 'Ozon' ? 'ozon' : 'wb')} onClick={() => onDrill({ marketplace: p.name })}>{p.name}</button></td>
          <td data-label="Выручка">{money(p.revenue)}</td><td data-label="Расходы">{money(p.expenses)}</td><td data-label="Прибыль"><strong>{money(p.profit)}</strong></td><td data-label="Маржа">{percent(p.margin)}</td></tr>)}</tbody></table></TableScroll>
        : <p className="empty">Продаж по площадкам за выбранный период нет.</p>}
    </section>
    <section className="panel"><div className="section-heading"><div><span className="eyebrow">ЖУРНАЛ</span><h2>Последние продажи</h2></div>
      <button className="secondary" onClick={() => onDrill({})}>Все операции <Icon name="arrow"/></button></div>
      <SalesTable sales={data.recentSales} onSelect={onSale}/>
    </section>
  </>;
}
