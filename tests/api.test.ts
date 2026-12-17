import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/server/app.ts';
import { fixture } from './fixture.ts';

test('HTTP validation, writes, report and conflict', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  try {
    const initial = await app.inject({ url: '/api/dashboard?from=2026-12-01&to=2026-12-31' });
    assert.equal(initial.statusCode, 200);
    assert.equal(initial.json().totals.profit, 161000);
    const detail = await app.inject({ url: '/api/sales/1' });
    assert.equal(detail.statusCode, 200);
    assert.equal(detail.json().allocations.reduce((sum: number, a: { amount: number }) => sum + a.amount, 0), 180000);
    const invalid = await app.inject({ method: 'POST', url: '/api/receipts', headers: { 'idempotency-key': randomUUID() }, payload: { quantity: -1 } });
    assert.equal(invalid.statusCode, 400);
    const receipt = await app.inject({ method: 'POST', url: '/api/receipts', headers: { 'idempotency-key': randomUUID() },
      payload: { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100000 } });
    assert.equal(receipt.statusCode, 201);
    const sale = await app.inject({ method: 'POST', url: '/api/sales', headers: { 'idempotency-key': randomUUID() },
      payload: { productId: 1, date: '2026-12-09', quantity: 3, unitAmount: 150000,
        marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0 } });
    assert.equal(sale.statusCode, 409);
    const page = await app.inject({ url: '/api/sales?limit=1&offset=1' });
    assert.equal(page.json().items.length, 1);
    assert.equal(page.json().total, 3);
    assert.equal((await app.inject({ url: '/api/sales/9999' })).statusCode, 404);
    assert.equal((await app.inject({ url: '/api/dashboard?from=2026-02-31' })).statusCode, 400);
  } finally { await app.close(); db.close(); }
});

test('public demo isolates sessions and rejects foreign writes', async () => {
  const app = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  try {
    const a = await app.inject({ url: '/api/dashboard' });
    const b = await app.inject({ url: '/api/dashboard' });
    const cookieA = a.cookies[0].value;
    const cookieB = b.cookies[0].value;
    assert.notEqual(cookieA, cookieB);
    const payload = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100000 };
    const denied = await app.inject({ method: 'POST', url: '/api/receipts', payload, cookies: { expim_demo: cookieA } });
    assert.equal(denied.statusCode, 403);
    const saved = await app.inject({ method: 'POST', url: '/api/receipts', payload,
      headers: { origin: 'https://test.azhukov-dev.ru', 'idempotency-key': randomUUID() }, cookies: { expim_demo: cookieA } });
    assert.equal(saved.statusCode, 201);
    const other = await app.inject({ url: '/api/dashboard', cookies: { expim_demo: cookieB } });
    assert.equal((await app.inject({ url: '/api/receipts', cookies: { expim_demo: cookieB } })).json().total, 3);
    assert.equal(other.json().stockValue, 280000);
  } finally { await app.close(); }
});

test('writes replay safely and reject reuse of a key for different input', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  const key = randomUUID();
  const payload = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 10000 };
  const post = (body: typeof payload, headers = { 'idempotency-key': key }) =>
    app.inject({ method: 'POST', url: '/api/receipts', headers, payload: body });
  try {
    expectStatus(await app.inject({ method: 'POST', url: '/api/receipts', payload }), 400);
    const first = await post(payload);
    const replay = await post({ ...payload });
    expectStatus(first, 201); expectStatus(replay, 201);
    assert.deepEqual(replay.json(), first.json());
    expectStatus(await post({ ...payload, quantity: 2 }), 409);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM receipts').get()!.n, 4);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM operation_requests').get()!.n, 1);
  } finally { await app.close(); db.close(); }
});

test('demo writes cannot create a new session after expiry', async () => {
  const app = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  const headers = { origin: 'https://test.azhukov-dev.ru', 'idempotency-key': randomUUID() };
  const payload = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 10000 };
  try {
    const initial = await app.inject('/api/dashboard');
    const cookie = initial.cookies[0].value;
    expectStatus(await app.inject({ method: 'POST', url: '/api/receipts', headers, payload }), 409);
    expectStatus(await app.inject({ method: 'POST', url: '/api/receipts', headers, payload,
      cookies: { expim_demo: randomUUID() } }), 409);
    expectStatus(await app.inject({ method: 'POST', url: '/api/receipts', headers, payload,
      cookies: { expim_demo: cookie } }), 201);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30 * 60 * 1000 + 1);
    try {
      expectStatus(await app.inject({ method: 'POST', url: '/api/receipts', headers, payload,
        cookies: { expim_demo: cookie } }), 409);
    } finally { clock.mockRestore(); }
  } finally { await app.close(); }
});

function expectStatus(response: { statusCode: number }, status: number) {
  assert.equal(response.statusCode, status);
}
