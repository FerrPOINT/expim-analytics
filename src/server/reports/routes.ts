import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { Period, DashboardSchema, ProductSchema, ReceiptSchema, SaleSchema,
  StockSchema, LotSchema, AllocationSchema, ExpenseSchema } from '../../shared/contracts.ts';
import { NotFoundError } from '../operations/errors.ts';
import { dashboard } from './reports.ts';

export function reportRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const listPeriod = Type.Object({
    ...Period.properties,
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    offset: Type.Optional(Type.Integer({ minimum: 0 }))
  }, { additionalProperties: false });
  function page<T>(items: T[], limit = 50, offset = 0) {
    return { items: items.slice(offset, offset + limit), total: items.length };
  }
  const paginated = (item: ReturnType<typeof Type.Object>) =>
    Type.Object({ items: Type.Array(item), total: Type.Number() });
  api.get('/api/dashboard', { schema: { querystring: Period, response: { 200: DashboardSchema } } }, async request =>
    dashboard(request.database, request.query.from, request.query.to));
  api.get('/api/products', { schema: { response: { 200: Type.Array(ProductSchema) } } }, async request => dashboard(request.database).products);
  api.get('/api/receipts', { schema: { querystring: listPeriod, response: { 200: paginated(ReceiptSchema) } } }, async request =>
    page(dashboard(request.database, request.query.from, request.query.to).receipts, request.query.limit, request.query.offset));
  api.get('/api/sales', { schema: { querystring: listPeriod, response: { 200: paginated(SaleSchema) } } }, async request =>
    page(dashboard(request.database, request.query.from, request.query.to).sales, request.query.limit, request.query.offset));
  api.get('/api/inventory', { schema: { querystring: Type.Object({ to: Type.Optional(Type.String()) }, { additionalProperties: false }),
    response: { 200: Type.Object({ stock: Type.Array(StockSchema), lots: Type.Array(LotSchema) }) } } },
    async request => {
      const { stock, lots } = dashboard(request.database, undefined, request.query.to);
      return { stock, lots };
    });
  api.get('/api/sales/:id', { schema: { params: Type.Object({ id: Type.Integer({ minimum: 1 }) }),
    response: { 200: Type.Object({ sale: SaleSchema, allocations: Type.Array(AllocationSchema), expenses: Type.Array(ExpenseSchema) }) } } }, async request => {
    const report = dashboard(request.database);
    const sale = report.sales.find(s => s.id === request.params.id);
    if (!sale) throw new NotFoundError('Продажа не найдена');
    return { sale, allocations: report.details.filter(a => a.sale_id === sale.id),
      expenses: report.saleExpenses.filter(e => e.sale_id === sale.id) };
  });
}
