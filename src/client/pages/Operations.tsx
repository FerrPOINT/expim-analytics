import { useCallback, useState } from 'react';
import { marketplaces, type Marketplace } from '../../shared/marketplaces.ts';
import type { Period, Product, SalesFilter } from '../../shared/contracts.ts';
import { getReceipts, getSales } from '../api/client.ts';
import { ResourceStatus, useResource } from '../api/useResource.tsx';
import { SalesTable } from '../components/SalesTable.tsx';
import { dateLabel, money, Pagination } from '../components/ui.tsx';

export function Operations({ period, filter, products, onFilter, onSale }: {
  period: Period; filter: SalesFilter; products: Pick<Product, 'id' | 'name'>[];
  onFilter: (filter: SalesFilter) => void; onSale: (id: number) => void;
}) {
  const [salesOffset, setSalesOffset] = useState(0);
  const [receiptsOffset, setReceiptsOffset] = useState(0);
  const sales = useResource(useCallback(signal => getSales(period, salesOffset, signal, filter), [period, salesOffset, filter]));
  const receipts = useResource(useCallback(signal => getReceipts(period, receiptsOffset, signal), [period, receiptsOffset]));
  return <>
    <section className="panel"><div className="section-heading"><h2>Продажи</h2></div>
      <div className="sales-filters">
        <label>Товар <select value={filter.productId ?? ''} onChange={e => {
          setSalesOffset(0); onFilter({ ...filter, productId: e.target.value ? Number(e.target.value) : undefined });
        }}><option value="">Все товары</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Площадка <select value={filter.marketplace ?? ''} onChange={e => {
          setSalesOffset(0); onFilter({ ...filter, marketplace: e.target.value as Marketplace || undefined });
        }}><option value="">Все площадки</option>{marketplaces.map(m => <option key={m}>{m}</option>)}</select></label>
        {(filter.productId || filter.marketplace) && <button className="text-button" onClick={() => {
          setSalesOffset(0); onFilter({});
        }}>Сбросить фильтры</button>}
      </div>
      {sales.data ? <><SalesTable sales={sales.data.items} onSelect={onSale}/>
        <Pagination offset={salesOffset} total={sales.data.total} onChange={setSalesOffset}/></>
        : <ResourceStatus error={sales.error} retry={sales.retry}/>}
    </section>
    <section className="panel"><div className="section-heading"><h2>Поступления</h2></div>
      {!receipts.data ? <ResourceStatus error={receipts.error} retry={receipts.retry}/> : <>
        {receipts.data.items.length ? <div className="table-scroll"><table><thead><tr><th>Дата</th><th>Товар</th><th>Количество</th><th>Цена закупки</th></tr></thead>
          <tbody>{receipts.data.items.map(r => <tr key={r.id}><td>{dateLabel(r.date)}</td><td><strong>{r.product}</strong></td><td>{r.quantity}</td><td>{money(r.unit_cost)}</td></tr>)}</tbody></table></div>
          : <p className="empty">Поступлений за выбранный период нет.</p>}
        <Pagination offset={receiptsOffset} total={receipts.data.total} onChange={setReceiptsOffset}/></>}
    </section>
  </>;
}
