import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { DemoSessions } from './demo.ts';
import { InputError, ConflictError, NotFoundError } from './operations/errors.ts';
import { operationRoutes } from './operations/routes.ts';
import { reportRoutes } from './reports/routes.ts';

declare module 'fastify' {
  interface FastifyRequest { database: DatabaseSync }
}
type Options = { database?: DatabaseSync; demoOrigin?: string; serveClient?: boolean; logger?: boolean };
export async function buildApp(options: Options = {}) {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 16384, trustProxy: false });
  const sessions = options.demoOrigin ? new DemoSessions() : undefined;
  if (!sessions && !options.database) throw new Error('Database is required');
  await app.register(cookie);
  if (sessions) await app.register(rateLimit, { max: 180, timeWindow: '1 minute' });
  app.decorateRequest('database', null as unknown as DatabaseSync);
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    if (sessions && request.method !== 'GET' && request.headers.origin !== options.demoOrigin)
      return reply.code(403).send({ error: 'Недопустимый источник запроса' });
    if (sessions) {
      let session;
      try { session = sessions.get(request.cookies.expim_demo); }
      catch { return reply.code(503).send({ error: 'Демо временно заполнено' }); }
      request.database = session.db;
      if (request.method === 'POST' && Number(session.db.prepare(
        'SELECT (SELECT COUNT(*) FROM receipts) + (SELECT COUNT(*) FROM sales) AS n'
      ).get()!.n) >= 500) return reply.code(429).send({ error: 'Достигнут лимит операций демо' });
      if (session.fresh) reply.setCookie('expim_demo', session.id, {
        path: '/', httpOnly: true, sameSite: 'lax', secure: options.demoOrigin!.startsWith('https:'), maxAge: 1800
      });
    } else {
      if (request.method !== 'GET' && request.headers.origin &&
          (!URL.canParse(request.headers.origin) || new URL(request.headers.origin).host !== request.headers.host))
        return reply.code(403).send({ error: 'Недопустимый источник запроса' });
      request.database = options.database!;
    }
    reply.header('Cache-Control', 'no-store');
  });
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
  reportRoutes(app);
  operationRoutes(app);
  app.get('/health', async () => ({ status: 'ok', revision: process.env.APP_REVISION ?? 'local' }));
  if (options.serveClient) await app.register(staticFiles, { root: resolve('dist/client'), prefix: '/' });
  app.addHook('onClose', async () => { sessions?.close(); });
  return app;
}
