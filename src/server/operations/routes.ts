import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { ProductInput, ReceiptInput, SaleInput, CreatedSchema, ClosePeriodInput, MappingInput, ReturnInput, CorrectionHistorySchema, type CorrectionHistory } from '../../shared/contracts.ts';
import type { Write } from '../database/writes.ts';

export function operationRoutes(app: FastifyInstance, write: Write, actor?: string) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const headers = Type.Object({
    'idempotency-key': Type.String({ pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' })
  }, { additionalProperties: true });
  api.post('/api/products', { schema: { headers, body: ProductInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'product', args: [request.body, request.headers['idempotency-key'], actor] })));
  api.post('/api/receipts', { schema: { headers, body: ReceiptInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'operation', args: ['receipt', request.body, request.headers['idempotency-key'], actor] })));
  api.post('/api/sales', { schema: { headers, body: SaleInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'operation', args: ['sale', request.body, request.headers['idempotency-key'], actor] })));
  const params = Type.Object({ id: Type.Integer({ minimum: 1, maximum: 2147483647 }) });
  api.get('/api/:kind/:id/corrections', { schema: { params: Type.Object({ ...params.properties,
    kind: Type.Union([Type.Literal('receipts'), Type.Literal('sales')]) }), response: { 200: Type.Array(CorrectionHistorySchema) } } }, async request =>
    request.database.prepare(`SELECT id, occurred_at, actor, previous_data, next_data FROM operation_corrections
      WHERE kind = ? AND record_id = ? ORDER BY id DESC`).all(request.params.kind === 'receipts' ? 'receipt' : 'sale', request.params.id) as CorrectionHistory[]);
  api.post('/api/receipts/:id/corrections', { schema: { headers, params, body: ReceiptInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'correction', args: ['receipt', request.params.id, request.body, request.headers['idempotency-key'], actor] })));
  api.post('/api/sales/:id/corrections', { schema: { headers, params, body: SaleInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'correction', args: ['sale', request.params.id, request.body, request.headers['idempotency-key'], actor] })));
  api.post('/api/period-closures', { schema: { headers, body: ClosePeriodInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'closure', args: [request.body.through, request.headers['idempotency-key'], actor] })));
  api.post('/api/returns', { schema: { headers, body: ReturnInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'return', args: [request.body.saleId, request.body.date, request.body.quantity,
      request.headers['idempotency-key'], actor] })));
  api.post('/api/products/:id/mappings', { schema: { headers, params: Type.Object({ id: Type.Integer({ minimum: 1, maximum: 2147483647 }) }),
    body: MappingInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(await write(request.database, { type: 'mappings', args: [request.params.id, request.body, request.headers['idempotency-key'], actor] })));
}
