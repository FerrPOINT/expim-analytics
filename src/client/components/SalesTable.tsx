import { useCallback } from 'react';
import type { Sale } from '../../shared/contracts.ts';
import { getSaleDetail } from '../data/client.ts';
import { ResourceStatus, useResource } from '../data/useResource.tsx';
import { categoryName, dateLabel, Icon, Modal, money, TableScroll } from './ui.tsx';

export function SalesTable({ sales, onSelect, filtered = false }: { sales: Sale[]; onSelect: (id: number) => void; filtered?: boolean }) {
  if (!sales.length) return <p className="empty">{filtered ? 'По выбранным фильтрам продаж нет.' : 'Продаж за выбранный период нет.'}</p>;
  return <TableScroll label="Таблица продаж"><table><thead><tr><th>Дата</th><th>Товар</th><th>Площадка</th><th>Кол-во</th><th>Выручка</th><th>Себестоимость</th><th><span className="sr-only">Детали</span></th></tr></thead>
    <tbody>{sales.map(s => <tr key={s.id}><td data-label="Дата">{dateLabel(s.date)}</td><td data-label="Товар"><strong>{s.product}</strong></td>
      <td data-label="Площадка"><span className={'badge ' + (s.marketplace === 'Ozon' ? 'ozon' : 'wb')}>{s.marketplace}</span></td>
      <td data-label="Количество">{s.quantity}</td><td data-label="Выручка">{money(s.revenue)}</td><td data-label="Себестоимость">{money(s.cogs)}</td>
      <td className="row-action"><button className="text-button" onClick={() => onSelect(s.id)}>Детали <Icon name="arrow"/></button></td></tr>)}</tbody></table></TableScroll>;
}
export function SaleDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const detail = useResource(useCallback(signal => getSaleDetail(id, signal), [id]));
  return <Modal title="Детализация продажи" onClose={onClose}>
    {!detail.data ? <ResourceStatus error={detail.error} retry={detail.retry}/> : <SaleCalculation detail={detail.data}/>}
  </Modal>;
}

function SaleCalculation({ detail }: { detail: import('../../shared/contracts.ts').SaleDetail }) {
  const { sale, allocations, expenses } = detail;
  return <>
    <p className="muted">{sale.product} · {sale.marketplace} · {dateLabel(sale.date)}</p>
    <h3>Выручка</h3><p>{sale.quantity} × {money(sale.unit_price)} = <strong>{money(sale.revenue)}</strong></p>
    <h3>Себестоимость FIFO</h3>
    <div className="calculation-list">{allocations.map(d => <div key={d.receipt_id}>
      <span>Партия №{d.receipt_id} от {dateLabel(d.date)}<small>{d.quantity} × {money(d.unit_cost)}</small></span><strong>{money(d.amount)}</strong>
    </div>)}
      <div><strong>Итого</strong><strong>{money(sale.cogs)}</strong></div>
    </div>
    <h3>Расходы</h3>
    <div className="calculation-list">{(['commission', 'logistics', 'advertising'] as const).map(category => {
      const expense = expenses.find(e => e.category === category);
      return expense && <div key={category}><span>{categoryName[category]}</span><strong>{money(expense.amount)}</strong></div>;
    })}</div>
    <div className="detail-total">Прибыль <strong>{money(sale.revenue - sale.cogs - sale.expenses)}</strong></div>
    {!!detail.revisions.length && <><h3>История пересчёта FIFO</h3>
      <div className="calculation-list">{detail.revisions.map((r, index) => <div key={index}>
        <span>{new Date(r.occurred_at).toLocaleString('ru-RU')} · {r.source_kind === 'receipt' ? 'Поступление' : 'Продажа'} №{r.source_id}</span>
        <strong>{money(r.previous_cogs)} → {money(r.next_cogs)}</strong>
      </div>)}</div></>}
  </>;
}
