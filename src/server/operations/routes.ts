import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { ReceiptInput, SaleInput } from '../../shared/contracts.ts';
import { addOperation } from './operations.ts';

export function operationRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  api.post('/api/receipts', { schema: { body: ReceiptInput } }, async (request, reply) =>
    reply.code(201).send(addOperation(request.database, 'receipt', request.body)));
  api.post('/api/sales', { schema: { body: SaleInput } }, async (request, reply) =>
    reply.code(201).send(addOperation(request.database, 'sale', request.body)));
}
