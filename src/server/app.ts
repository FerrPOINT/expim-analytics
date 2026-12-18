import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { DemoSessions, DemoSessionExpiredError, demoWriteLimitReached } from './demo.ts';
import { InputError, ConflictError, NotFoundError } from './domain/errors.ts';
import { operationRoutes } from './operations/routes.ts';
import { reportRoutes } from './reports/routes.ts';
import { protectApplication, type OperatorAccess } from './access.ts';
import { marketplaceRoutes } from './marketplaces/routes.ts';
import { createWriter } from './database/writes.ts';

declare module 'fastify' {
  interface FastifyRequest { database: DatabaseSync }
}
type Options = { database?: DatabaseSync; demoOrigin?: string; access?: OperatorAccess; exampleData?: boolean; serveClient?: boolean; logger?: boolean; trustedProxies?: string[] };
export async function buildApp(options: Options = {}) {
  if (options.access && (options.demoOrigin || options.exampleData)) throw new Error('Operator access cannot be combined with demo data');
  if (options.demoOrigin !== undefined) {
    const origin = URL.canParse(options.demoOrigin) ? new URL(options.demoOrigin) : undefined;
    if (!origin || !['http:', 'https:'].includes(origin.protocol) || origin.origin !== options.demoOrigin)
      throw new Error('DEMO_ORIGIN must be an HTTP(S) origin without a path');
  }
  const app = Fastify({
    logger: options.logger ? { redact: ['req.headers.authorization', 'req.headers.cookie'] } : false, bodyLimit: 16384, trustProxy: options.trustedProxies ?? false,
    ajv: { customOptions: { removeAdditional: false } }
  });
  const sessions = options.demoOrigin ? new DemoSessions() : undefined;
  if (!sessions && !options.database) throw new Error('Database is required');
  await app.register(cookie);
  if (sessions) await app.register(rateLimit, {
    max: 180, timeWindow: '1 minute',
    allowList: request => !request.url.startsWith('/api/'),
      keyGenerator: request => sessions.has(request.cookies.expim_demo)
      ? 'session:' + request.cookies.expim_demo : 'ip:' + request.ip
  });
  if (options.access) {
    await app.register(rateLimit, { global: false, max: 10, timeWindow: '1 minute' });
    protectApplication(app, options.access, app.createRateLimit());
  }
  app.decorateRequest('database', null as unknown as DatabaseSync);
  app.addHook('onRequest', async (request, reply) => {
    if (!sessions && !options.access && !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(request.headers.host ?? ''))
      return reply.code(403).send({ error: 'Недопустимый адрес сервера' });
    if (!request.url.startsWith('/api/')) return;
    const readOnly = request.method === 'GET' || request.method === 'HEAD';
    if (sessions && !readOnly && request.headers.origin !== options.demoOrigin)
      return reply.code(403).send({ error: 'Недопустимый источник запроса' });
    if (sessions) {
      if (request.url === '/api/demo/session' || request.url === '/api/demo/reset') return;
      const id = request.cookies.expim_demo;
      if (!id && readOnly) request.database = sessions.publicDatabase;
      else {
        try { request.database = sessions.get(id).db; }
        catch (error) {
          if (error instanceof DemoSessionExpiredError) return reply.code(409).send({ error: error.message });
          return reply.code(503).send({ error: 'Демо временно заполнено' });
        }
      }
      const key = request.headers['idempotency-key'];
      const replay = typeof key === 'string' && request.database.prepare('SELECT 1 FROM operation_requests WHERE request_key = ?').get(key);
      if (request.method === 'POST' && !replay && demoWriteLimitReached(request.database, /^\/api\/(products|receipts|sales)$/.test(request.url)))
        return reply.code(429).send({ error: 'Достигнут лимит операций демо' });
    } else {
      if (!options.access && !readOnly && request.headers.origin &&
          (!URL.canParse(request.headers.origin) || new URL(request.headers.origin).host !== request.headers.host))
        return reply.code(403).send({ error: 'Недопустимый источник запроса' });
      request.database = options.database!;
    }
    reply.header('Cache-Control', 'no-store');
  });
  if (sessions) {
    const creationLimit = app.createRateLimit({ max: 80, timeWindow: 30 * 60 * 1000, keyGenerator: () => 'demo-session-creation' });
    const clientCreationLimit = app.createRateLimit({ max: 3, timeWindow: 5 * 60 * 1000, keyGenerator: request => 'demo-create:' + request.ip });
    app.post('/api/demo/session', async (request, reply) => {
      if (request.cookies.expim_demo) {
        try { sessions.get(request.cookies.expim_demo); return { status: 'ok' }; }
        catch { return reply.code(409).send({ error: 'Демо-сессия истекла. Начните новую сессию.' }); }
      }
      const clientLimit = await clientCreationLimit(request);
      if (!clientLimit.isAllowed && clientLimit.isExceeded) return reply.code(429).send({ error: 'Слишком много новых демо-сессий' });
      const limit = await creationLimit(request);
      if (!limit.isAllowed && limit.isExceeded) return reply.code(429).send({ error: 'Лимит новых демо-сессий исчерпан' });
      try {
        const session = sessions.get(undefined, true);
        reply.setCookie('expim_demo', session.id, { path: '/', httpOnly: true, sameSite: 'lax',
          secure: options.demoOrigin!.startsWith('https:'), maxAge: 86400 });
        return { status: 'ok' };
      } catch { return reply.code(503).send({ error: 'Демо временно заполнено' }); }
    });
    app.post('/api/demo/reset', async (request, reply) => {
      sessions.reset(request.cookies.expim_demo);
      reply.clearCookie('expim_demo', { path: '/' });
      return { status: 'ok' };
    });
  }
  app.setErrorHandler((error, _request, reply) => {
    if (!(error instanceof Error)) return reply.code(500).send({ error: 'Внутренняя ошибка сервера' });
    if (error instanceof ConflictError) return reply.code(409).send({ error: error.message });
    if (error instanceof NotFoundError) return reply.code(404).send({ error: error.message });
    const httpError = error as Error & { validation?: unknown; statusCode?: number };
    if (error instanceof InputError || httpError.validation) return reply.code(400).send({ error: error.message });
    if (httpError.statusCode && httpError.statusCode < 500) return reply.code(httpError.statusCode).send({ error: error.message });
    app.log.error(error);
    return reply.code(500).send({ error: 'Внутренняя ошибка сервера' });
  });
  reportRoutes(app, sessions ? 'demo' : options.exampleData ? 'example' : 'local');
  const writer = createWriter(sessions ? undefined : options.database);
  operationRoutes(app, writer.write, options.access?.username);
  if (!sessions && !options.exampleData) marketplaceRoutes(app, writer.write, options.access?.username);
  app.get('/health', async () => ({ status: 'ok', revision: process.env.APP_REVISION ?? 'local' }));
  if (options.serveClient) await app.register(staticFiles, { root: resolve('dist/client'), prefix: '/', cacheControl: !options.access });
  app.addHook('onClose', async () => { await writer.close(); sessions?.close(); });
  return app;
}
