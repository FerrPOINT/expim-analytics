import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

export type OperatorAccess = { origin: string; username: string; password: string };

export function readOperatorAccess(env: NodeJS.ProcessEnv): OperatorAccess {
  const { APP_ORIGIN: origin, OPERATOR_USER: username, OPERATOR_PASSWORD_FILE: file } = env;
  if (!origin || !URL.canParse(origin) || new URL(origin).origin !== origin || !origin.startsWith('https://'))
    throw new Error('APP_ORIGIN must be an HTTPS origin');
  if (!username || !/^[a-zA-Z0-9._-]{1,64}$/.test(username)) throw new Error('Invalid OPERATOR_USER');
  if (!file) throw new Error('OPERATOR_PASSWORD_FILE is required');
  const password = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
  if (password.length < 24 || password.length > 256 || /[\r\n]/.test(password))
    throw new Error('Operator password must contain 24–256 characters on one line');
  return { origin, username, password };
}

export function protectApplication(app: FastifyInstance, access: OperatorAccess, checkFailure: ReturnType<FastifyInstance['createRateLimit']>) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = digest(access.username + ':' + access.password);
  const host = new URL(access.origin).host;
  app.addHook('onRequest', async (request, reply) => {
    if (request.url.split('?')[0] === '/health' && (request.method === 'GET' || request.method === 'HEAD')) return;
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (request.headers.host !== host) return reply.code(403).send({ error: 'Недопустимый адрес сервера' });
    const header = request.headers.authorization;
    const supplied = header?.startsWith('Basic ') && header.length <= 2048
      ? Buffer.from(header.slice(6), 'base64').toString('utf8') : '';
    if (!timingSafeEqual(expected, digest(supplied))) {
      const limit = await checkFailure(request);
      if (!limit.isAllowed && limit.isExceeded) return reply.code(429).send({ error: 'Слишком много попыток входа' });
      return reply.header('WWW-Authenticate', 'Basic realm="EXPIM", charset="UTF-8"')
        .code(401).send({ error: 'Требуется вход оператора' });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.origin !== access.origin)
      return reply.code(403).send({ error: 'Недопустимый источник запроса' });
  });
}
