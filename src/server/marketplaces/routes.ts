import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { CreatedSchema, SourceApplyInput, SourceCheckSchema, SourceDetailSchema, SourceReconcileInput, SourceSchema } from '../../shared/contracts.ts';
import { sourceChecks, sourceDetail, sourcePage } from './staging.ts';
import type { Write } from '../database/writes.ts';

export function marketplaceRoutes(app: FastifyInstance, write: Write, actor?: string) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const params = Type.Object({ id: Type.Integer({ minimum: 1, maximum: 2147483647 }) });
  const paging = Type.Object({ limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    offset: Type.Optional(Type.Integer({ minimum: 0 })) }, { additionalProperties: false });
  api.get('/api/sources', { schema: { querystring: paging,
    response: { 200: Type.Object({ items: Type.Array(SourceSchema), total: Type.Number() }) } } }, async request =>
    sourcePage(request.database, request.query.limit ?? 50, request.query.offset ?? 0));
  api.get('/api/sources/:id', { schema: { params, response: { 200: SourceDetailSchema } } }, async request =>
    sourceDetail(request.database, request.params.id));
  api.get('/api/source-checks', { schema: { response: { 200: Type.Array(SourceCheckSchema) } } }, async request => sourceChecks(request.database));
  api.post('/api/sources/:id/reconciliation', { schema: { params, body: SourceReconcileInput,
    headers: Type.Object({ 'idempotency-key': Type.String({ pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' }) }, { additionalProperties: true }),
    response: { 201: CreatedSchema } } }, async (request, reply) => reply.code(201).send(await write(request.database,
    { type: 'reconcile', args: [request.params.id, request.body.version, request.body.saleId, request.body.revenue, request.body.expenses,
      request.headers['idempotency-key'], actor] })));
  api.post('/api/sources/:id/apply', { schema: { params, body: SourceApplyInput,
    headers: Type.Object({ 'idempotency-key': Type.String({ pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' }) }, { additionalProperties: true }),
    response: { 201: CreatedSchema } } }, async (request, reply) => reply.code(201).send(await write(request.database,
    { type: 'apply', args: [request.params.id, request.body.version, request.body.saleId, request.body.sale, request.body.revenue,
      request.body.expenses, request.headers['idempotency-key'], actor] })));
}
