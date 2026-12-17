import { useCallback, useState } from 'react';
import { getInventory } from '../data/client.ts';
import { ResourceStatus, useResource } from '../data/useResource.tsx';
import { dateLabel, money, Pagination, TableScroll } from '../components/ui.tsx';

export function Inventory({ to }: { to: string }) {
  const [offset, setOffset] = useState(0);
  const inventory = useResource(useCallback(signal => getInventory(to, offset, signal), [to, offset]));
  return <section className="panel"><div className="section-heading"><div><span className="eyebrow">FIFO</span><h2>Остатки на {dateLabel(to)}</h2></div></div>
    {!inventory.data ? <ResourceStatus error={inventory.error} retry={inventory.retry}/> : <>
      {!!inventory.data.total && <div className="inventory-summary">
        <div><span>Товарных единиц</span><strong>{inventory.data.stock.reduce((sum, item) => sum + item.quantity, 0).toLocaleString('ru-RU')}</strong></div>
        <div><span>Стоимость остатков</span><strong>{money(inventory.data.stock.reduce((sum, item) => sum + item.value, 0))}</strong></div>
        <div><span>Доступных партий</span><strong>{inventory.data.total.toLocaleString('ru-RU')}</strong></div>
      </div>}
      {inventory.data.lots.length ? <TableScroll label="Таблица остатков"><table><thead><tr><th>Товар</th><th>Партия</th><th>Дата</th><th>Остаток</th><th>Цена</th><th>Стоимость</th></tr></thead>
        <tbody>{inventory.data.lots.map(l => <tr key={l.id}><td data-label="Товар"><strong>{l.product}</strong></td><td data-label="Партия">№{l.id}</td><td data-label="Дата">{dateLabel(l.date)}</td>
          <td data-label="Остаток">{l.quantity}</td><td data-label="Цена">{money(l.unit_cost)}</td><td data-label="Стоимость">{money(l.value)}</td></tr>)}</tbody></table></TableScroll>
        : <p className="empty">На выбранную дату остатков нет.</p>}
      <Pagination offset={offset} total={inventory.data.total} onChange={setOffset}/></>}
  </section>;
}
