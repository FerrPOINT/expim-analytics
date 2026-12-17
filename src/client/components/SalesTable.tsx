import type { Dashboard, Sale } from '../../shared/contracts.ts';
import { categoryName, dateLabel, Icon, Modal, money } from './ui.tsx';

export function SalesTable({ sales, onSelect }: { sales: Sale[]; onSelect: (id: number) => void }) {
  if (!sales.length) return <p className="empty">Продаж за выбранный период нет.</p>;
  return <div className="table-scroll"><table><thead><tr><th>Дата</th><th>Товар</th><th>Площадка</th><th>Кол-во</th><th>Выручка</th><th>Себестоимость</th><th><span className="sr-only">Детали</span></th></tr></thead>
    <tbody>{sales.map(s => <tr key={s.id}><td>{dateLabel(s.date)}</td><td><strong>{s.product}</strong></td>
      <td><span className={'badge ' + (s.marketplace === 'Ozon' ? 'ozon' : 'wb')}>{s.marketplace}</span></td>
      <td>{s.quantity}</td><td>{money(s.revenue)}</td><td>{money(s.cogs)}</td>
      <td><button className="text-button" onClick={() => onSelect(s.id)}>Детали <Icon name="arrow"/></button></td></tr>)}</tbody></table></div>;
}
export function SaleDetail({ data, id, onClose }: { data: Dashboard; id: number; onClose: () => void }) {
  const sale = data.sales.find(s => s.id === id);
  if (!sale) return null;
  return <Modal title="Детализация продажи" onClose={onClose}>
    <p className="muted">{sale.product} · {sale.marketplace} · {dateLabel(sale.date)}</p>
    <h3>Выручка</h3><p>{sale.quantity} × {money(sale.unit_price)} = <strong>{money(sale.revenue)}</strong></p>
    <h3>Себестоимость FIFO</h3>
    {data.details.filter(d => d.sale_id === id).map(d => <p key={d.receipt_id}>Партия №{d.receipt_id} от {dateLabel(d.date)}<br/>{d.quantity} × {money(d.unit_cost)} = {money(d.amount)}</p>)}
    <p><strong>Итого {money(sale.cogs)}</strong></p>
    <h3>Расходы</h3>
    {data.saleExpenses.filter(e => e.sale_id === id).map(e => <p key={e.category}>{categoryName[e.category]} · {money(e.amount)}</p>)}
    <div className="detail-total">Прибыль <strong>{money(sale.revenue - sale.cogs - sale.expenses)}</strong></div>
  </Modal>;
}
