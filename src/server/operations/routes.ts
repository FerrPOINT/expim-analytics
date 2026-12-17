import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { ProductInput, ReceiptInput, SaleInput, CreatedSchema } from '../../shared/contracts.ts';
import { addOperation } from './operations.ts';
import { addProduct } from '../catalog/products.ts';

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
}
