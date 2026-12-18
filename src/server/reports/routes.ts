import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { Period, SalesFilter, DashboardSchema, ProductSchema, ReceiptSchema, SaleSchema,
  InventorySchema, SaleDetailSchema, ReturnSchema } from '../../shared/contracts.ts';
import { dashboard, inventory, products, receiptsPage, returnsPage, saleDetail, salesPage } from './reports.ts';

export function reportRoutes(app: FastifyInstance, dataMode: 'demo' | 'example' | 'local') {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const paging = {
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    offset: Type.Optional(Type.Integer({ minimum: 0 }))
  };
  const listPeriod = Type.Object({ ...Period.properties, ...paging }, { additionalProperties: false });
  const salesPeriod = Type.Object({ ...listPeriod.properties, ...SalesFilter.properties }, { additionalProperties: false });
  const page = (item: ReturnType<typeof Type.Object>) =>
    Type.Object({ items: Type.Array(item), total: Type.Number() });

  api.get('/api/dashboard', { schema: { querystring: Period, response: { 200: DashboardSchema } } }, async request =>
    ({ ...dashboard(request.database, request.query.from, request.query.to), dataMode }));
  api.get('/api/products', { schema: { response: { 200: Type.Array(ProductSchema) } } }, async request =>
    products(request.database));
  api.get('/api/receipts', { schema: { querystring: listPeriod, response: { 200: page(ReceiptSchema) } } }, async request =>
    receiptsPage(request.database, request.query.from, request.query.to, request.query.limit, request.query.offset));
  api.get('/api/returns', { schema: { querystring: listPeriod, response: { 200: page(ReturnSchema) } } }, async request =>
    returnsPage(request.database, request.query.from, request.query.to, request.query.limit, request.query.offset));
  api.get('/api/sales', { schema: { querystring: salesPeriod, response: { 200: page(SaleSchema) } } }, async request =>
    salesPage(request.database, request.query.from, request.query.to, request.query.limit, request.query.offset,
      { productId: request.query.productId, marketplace: request.query.marketplace, expenseCategory: request.query.expenseCategory }));
  api.get('/api/inventory', { schema: {
    querystring: Type.Object({ to: Type.Optional(Period.properties.to), ...paging }, { additionalProperties: false }),
    response: { 200: InventorySchema }
  } }, async request => inventory(request.database, request.query.to, request.query.limit, request.query.offset));
  api.get('/api/sales/:id', { schema: {
    params: Type.Object({ id: Type.Integer({ minimum: 1 }) }), response: { 200: SaleDetailSchema }
  } }, async request => saleDetail(request.database, request.params.id));
}
