import type { Dashboard } from '../../shared/contracts.ts';
import { SalesTable } from '../components/SalesTable.tsx';
import { dateLabel, money } from '../components/ui.tsx';

export function Operations({ data, onSale }: { data: Dashboard; onSale: (id: number) => void }) {
  return <>
    <section className="panel"><div className="section-heading"><h2>Продажи</h2></div><SalesTable sales={data.sales} onSelect={onSale}/></section>
    <section className="panel"><div className="section-heading"><h2>Поступления</h2></div>
      {data.receipts.length ? <div className="table-scroll"><table><thead><tr><th>Дата</th><th>Товар</th><th>Количество</th><th>Цена закупки</th></tr></thead>
        <tbody>{data.receipts.map(r => <tr key={r.id}><td>{dateLabel(r.date)}</td><td><strong>{r.product}</strong></td><td>{r.quantity}</td><td>{money(r.unit_cost)}</td></tr>)}</tbody></table></div>
        : <p className="empty">Поступлений за выбранный период нет.</p>}
    </section>
  </>;
}
