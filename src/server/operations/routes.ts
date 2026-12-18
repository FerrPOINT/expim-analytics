import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { ProductInput, ReceiptInput, SaleInput, CreatedSchema, ClosePeriodInput, MappingInput } from '../../shared/contracts.ts';
import { addOperation } from './operations.ts';
import { addProduct, updateMappings } from '../catalog/products.ts';
import { closePeriod } from './history.ts';

export function operationRoutes(app: FastifyInstance, actor?: string) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const headers = Type.Object({
    'idempotency-key': Type.String({ pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' })
  }, { additionalProperties: true });
  api.post('/api/products', { schema: { headers, body: ProductInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(addProduct(request.database, request.body, request.headers['idempotency-key'], actor)));
  api.post('/api/receipts', { schema: { headers, body: ReceiptInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(addOperation(request.database, 'receipt', request.body, request.headers['idempotency-key'], actor)));
  api.post('/api/sales', { schema: { headers, body: SaleInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(addOperation(request.database, 'sale', request.body, request.headers['idempotency-key'], actor)));
  api.post('/api/period-closures', { schema: { headers, body: ClosePeriodInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(closePeriod(request.database, request.body.through, request.headers['idempotency-key'], actor)));
  api.post('/api/products/:id/mappings', { schema: { headers, params: Type.Object({ id: Type.Integer({ minimum: 1, maximum: 2147483647 }) }),
    body: MappingInput, response: { 201: CreatedSchema } } }, async (request, reply) =>
    reply.code(201).send(updateMappings(request.database, request.params.id, request.body, request.headers['idempotency-key'], actor)));
}
