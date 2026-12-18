import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.ts';
import { readOperatorAccess } from '../src/server/access.ts';
import { fixture } from './fixture.ts';

const access = { origin: 'https://analytics.example', username: 'operator', password: 'a-long-test-password-123456' };
const authorization = 'Basic ' + Buffer.from(access.username + ':' + access.password).toString('base64');
const headers = { host: 'analytics.example', authorization };

test('production requires explicit HTTPS origin and operator credentials', () => {
  expect(() => readOperatorAccess({})).toThrow('APP_ORIGIN');
  expect(() => readOperatorAccess({ APP_ORIGIN: 'http://analytics.example' })).toThrow('APP_ORIGIN');
  expect(() => readOperatorAccess({ APP_ORIGIN: access.origin })).toThrow('OPERATOR_USER');
  expect(() => readOperatorAccess({ APP_ORIGIN: access.origin, OPERATOR_USER: 'operator' })).toThrow('OPERATOR_PASSWORD_FILE');
});

test('validates the operator password file without exposing its contents', () => {
  const dir = mkdtempSync(join(tmpdir(), 'expim-access-'));
  const file = join(dir, 'password');
  const env = { APP_ORIGIN: access.origin, OPERATOR_USER: access.username, OPERATOR_PASSWORD_FILE: file };
  try {
    for (const password of ['short', 'x'.repeat(257), 'x'.repeat(24) + '\nextra']) {
      writeFileSync(file, password);
      expect(() => readOperatorAccess(env)).toThrow('Operator password');
    }
    writeFileSync(file, access.password + '\n');
    expect(readOperatorAccess(env)).toEqual(access);
  } finally { unlinkSync(file); rmdirSync(dir); }
});

test('protects data and writes, records an atomic audit event once on replay', async () => {
  const db = fixture();
  const app = await buildApp({ database: db, access });
  const payload = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 10000 };
  const key = randomUUID();
  const post = (origin?: string) => app.inject({ method: 'POST', url: '/api/receipts', payload,
    headers: { ...headers, 'idempotency-key': key, ...(origin && { origin }) } });
  try {
    expect((await app.inject('/health')).statusCode).toBe(200);
    expect((await app.inject({ url: '/', headers: { host: headers.host } })).statusCode).toBe(401);
    const page = await app.inject({ url: '/api/dashboard', headers });
    expect(page.statusCode).toBe(200);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect((await app.inject({ url: '/api/dashboard', headers: { host: headers.host } })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/dashboard', headers: { ...headers, host: 'other.example' } })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/dashboard', headers })).statusCode).toBe(200);
    expect((await post()).statusCode).toBe(403);
    expect((await post('https://other.example')).statusCode).toBe(403);
    const first = await post(access.origin);
    expect(first.statusCode).toBe(201);
    expect((await post(access.origin)).json()).toEqual(first.json());
    const events = db.prepare('SELECT actor, operation, record_id, request_key FROM audit_events').all();
    expect(events).toHaveLength(1);
    expect({ ...events[0] }).toEqual({ actor: 'operator', operation: 'receipt', record_id: first.json().id, request_key: key });
  } finally { await app.close(); db.close(); }
});

test('limits failed authentication attempts', async () => {
  const db = fixture();
  const app = await buildApp({ database: db, access });
  try {
    for (let i = 0; i < 10; i++)
      expect((await app.inject({ url: '/api/dashboard', headers: { host: headers.host } })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/dashboard', headers: { host: headers.host } })).statusCode).toBe(429);
    expect((await app.inject({ url: '/api/dashboard', headers })).statusCode).toBe(200);
  } finally { await app.close(); db.close(); }
});

test('rolls back the write when the audit event cannot be saved', async () => {
  const db = fixture();
  db.exec("CREATE TRIGGER reject_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END");
  const app = await buildApp({ database: db, access });
  try {
    const response = await app.inject({ method: 'POST', url: '/api/products',
      headers: { ...headers, origin: access.origin, 'idempotency-key': randomUUID() },
      payload: { sku: 'NEW-SKU', name: 'Новый товар' } });
    expect(response.statusCode).toBe(500);
    expect(db.prepare("SELECT COUNT(*) AS n FROM products WHERE sku = 'NEW-SKU'").get()!.n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM operation_requests').get()!.n).toBe(0);
  } finally { await app.close(); db.close(); }
});
