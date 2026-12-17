import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { Period } from '../../shared/contracts.ts';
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
  api.get('/api/dashboard', { schema: { querystring: Period } }, async request =>
    dashboard(request.database, request.query.from, request.query.to));
  api.get('/api/products', async request => dashboard(request.database).products);
  api.get('/api/receipts', { schema: { querystring: listPeriod } }, async request =>
    page(dashboard(request.database, request.query.from, request.query.to).receipts, request.query.limit, request.query.offset));
  api.get('/api/sales', { schema: { querystring: listPeriod } }, async request =>
    page(dashboard(request.database, request.query.from, request.query.to).sales, request.query.limit, request.query.offset));
  api.get('/api/inventory', { schema: { querystring: Type.Object({ to: Type.Optional(Type.String()) }, { additionalProperties: false }) } },
    async request => {
      const { stock, lots } = dashboard(request.database, undefined, request.query.to);
      return { stock, lots };
    });
  api.get('/api/sales/:id', { schema: { params: Type.Object({ id: Type.Integer({ minimum: 1 }) }) } }, async request => {
    const report = dashboard(request.database);
    const sale = report.sales.find(s => s.id === request.params.id);
    if (!sale) throw new NotFoundError('Продажа не найдена');
    return { sale, allocations: (report.details as unknown as { sale_id: number }[]).filter(a => a.sale_id === sale.id),
      expenses: (report.saleExpenses as unknown as { sale_id: number }[]).filter(e => e.sale_id === sale.id) };
  });
}
