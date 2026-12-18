import { useCallback, useEffect, useState } from 'react';
import { marketplaces, type Marketplace } from '../../shared/marketplaces.ts';
import type { ExpenseCategory, Period, Product, SalesFilter } from '../../shared/contracts.ts';
import { getReceipts, getSales } from '../data/client.ts';
import { ResourceStatus, useResource } from '../data/useResource.tsx';
import { SalesTable } from '../components/SalesTable.tsx';
import { Select } from '../components/Select.tsx';
import { categoryName, dateLabel, money, Pagination, TableScroll } from '../components/ui.tsx';

export function Operations({ period, filter, products, onFilter, onSale }: {
  period: Period; filter: SalesFilter; products: Pick<Product, 'id' | 'sku' | 'name'>[];
  onFilter: (filter: SalesFilter) => void; onSale: (id: number) => void;
}) {
  const [salesOffset, setSalesOffset] = useState(0);
  const [receiptsOffset, setReceiptsOffset] = useState(0);
  useEffect(() => { setSalesOffset(0); }, [filter.productId, filter.marketplace, filter.expenseCategory]);
  const sales = useResource(useCallback(signal => getSales(period, salesOffset, signal, filter), [period, salesOffset, filter]));
  const receipts = useResource(useCallback(signal => getReceipts(period, receiptsOffset, signal), [period, receiptsOffset]));
  return <>
    <section className="panel"><div className="section-heading"><h2>Продажи</h2></div>
      <div className="sales-filters">
        <Select label="Товар" value={String(filter.productId ?? '')} searchable onChange={value => {
          setSalesOffset(0); onFilter({ ...filter, productId: value ? Number(value) : undefined });
        }} options={[{ value: '', label: 'Все товары' }, ...products.map(p => ({ value: String(p.id), label: p.name + ' · ' + p.sku })),
          ...(filter.productId && !products.some(p => p.id === filter.productId)
            ? [{ value: String(filter.productId), label: 'Товар №' + filter.productId + ' недоступен' }] : [])]}/>
        <Select label="Площадка" value={filter.marketplace ?? ''} onChange={value => {
          setSalesOffset(0); onFilter({ ...filter, marketplace: value as Marketplace || undefined });
        }} options={[{ value: '', label: 'Все площадки' }, ...marketplaces.map(m => ({ value: m, label: m }))]}/>
        <Select label="Расход" value={filter.expenseCategory ?? ''} onChange={value => {
          setSalesOffset(0); onFilter({ ...filter, expenseCategory: value as ExpenseCategory || undefined });
        }} options={[{ value: '', label: 'Все расходы' }, ...Object.entries(categoryName).map(([value, label]) => ({ value, label }))]}/>
        {(filter.productId || filter.marketplace || filter.expenseCategory) && <button className="text-button" onClick={() => {
          setSalesOffset(0); onFilter({});
        }}>Сбросить фильтры</button>}
      </div>
      {sales.data ? <><SalesTable sales={sales.data.items} onSelect={onSale} filtered={!!(filter.productId || filter.marketplace || filter.expenseCategory)}/>
        <Pagination offset={salesOffset} total={sales.data.total} onChange={setSalesOffset}/></>
        : <ResourceStatus error={sales.error} retry={sales.retry}/>}
    </section>
    <section className="panel"><div className="section-heading"><h2>Поступления</h2></div>
      {!receipts.data ? <ResourceStatus error={receipts.error} retry={receipts.retry}/> : <>
        {receipts.data.items.length ? <TableScroll label="Таблица поступлений"><table><thead><tr><th>Дата</th><th>Товар</th><th>Количество</th><th>Цена закупки</th></tr></thead>
          <tbody>{receipts.data.items.map(r => <tr key={r.id}><td data-label="Дата">{dateLabel(r.date)}</td><td data-label="Товар"><strong>{r.product}</strong></td><td data-label="Количество">{r.quantity}</td><td data-label="Цена закупки">{money(r.unit_cost)}</td></tr>)}</tbody></table></TableScroll>
          : <p className="empty">Поступлений за выбранный период нет.</p>}
        <Pagination offset={receiptsOffset} total={receipts.data.total} onChange={setReceiptsOffset}/></>}
    </section>
  </>;
}
