import type { Dashboard } from '../../shared/contracts.ts';
import { dateLabel, money } from '../components/ui.tsx';

export function Inventory({ data, to }: { data: Dashboard; to: string }) {
  return <section className="panel"><div className="section-heading"><div><span className="eyebrow">FIFO</span><h2>Остатки на {dateLabel(to)}</h2></div></div>
    {data.lots.length ? <div className="table-scroll"><table><thead><tr><th>Товар</th><th>Партия</th><th>Дата</th><th>Остаток</th><th>Цена</th><th>Стоимость</th></tr></thead>
      <tbody>{data.lots.map(l => <tr key={l.id}><td><strong>{l.product}</strong></td><td>№{l.id}</td><td>{dateLabel(l.date)}</td>
        <td>{l.quantity}</td><td>{money(l.unit_cost)}</td><td>{money(l.value)}</td></tr>)}</tbody></table></div>
      : <p className="empty">На выбранную дату остатков нет.</p>}
  </section>;
}
