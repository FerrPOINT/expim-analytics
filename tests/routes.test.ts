import { expect, test, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/server/app.ts';
import { DemoSessions } from '../src/server/demo.ts';
import { addOperation } from '../src/server/operations/operations.ts';
import { fixture } from './fixture.ts';

test('reports expose paginated, dated and detailed results', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  try {
    const products = await app.inject('/api/products');
    expect(products.json()).toHaveLength(2);
    const receipts = await app.inject('/api/receipts?from=2026-12-03&to=2026-12-04&limit=1&offset=1');
    expect(receipts.json().total).toBe(2);
    expect(receipts.json().items[0].id).toBe(2);
    const inventory = await app.inject('/api/inventory?to=2026-12-05');
    expect(inventory.json().stock[0].quantity).toBe(2);
    expect(inventory.json().lots.length).toBeGreaterThan(0);
    expect((await app.inject('/api/inventory?to=2026-02-31')).statusCode).toBe(400);
    expect((await app.inject('/api/sales?limit=101')).statusCode).toBe(400);
    const filtered = (await app.inject('/api/sales?productId=1&marketplace=Ozon')).json();
    expect(filtered.total).toBe(1);
    expect(filtered.items[0].id).toBe(1);
    expect((await app.inject('/api/sales?marketplace=unknown')).statusCode).toBe(400);
    expect((await app.inject('/api/sales/999')).statusCode).toBe(404);
    expect((await app.inject('/health')).json().status).toBe('ok');
  } finally { await app.close(); db.close(); }
});

test('dashboard stays bounded while journals and details include older sales', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  try {
    addOperation(db, 'receipt', { productId: 2, date: '2026-12-08', quantity: 5, unitAmount: 50000 });
    for (let day = 9; day <= 13; day++) addOperation(db, 'sale', {
      productId: 2, date: `2026-12-${String(day).padStart(2, '0')}`, quantity: 1,
      unitAmount: 80000, marketplace: 'Ozon', commission: 0, logistics: 0, advertising: 0
    });
    const summary = (await app.inject('/api/dashboard')).json();
    expect(summary.recentSales).toHaveLength(5);
    expect(summary).not.toHaveProperty('allocations');
    const page = (await app.inject('/api/sales?limit=2&offset=6')).json();
    expect(page.total).toBe(8);
    expect(page.items.map((s: { id: number }) => s.id)).toEqual([2, 1]);
    const detail = (await app.inject('/api/sales/1')).json();
    expect(detail.allocations).toHaveLength(2);
    expect(detail.expenses).toHaveLength(3);
    const lots = (await app.inject('/api/inventory?limit=1&offset=1')).json();
    expect(lots.lots).toHaveLength(1);
    expect(lots.total).toBeGreaterThan(1);
  } finally { await app.close(); db.close(); }
});

test('local writes reject foreign and malformed origins, and accept same host', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  const payload = { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 10000 };
  try {
    for (const origin of ['null', 'https://other.example']) {
      expect((await app.inject({ method: 'POST', url: '/api/receipts', headers: { origin }, payload })).statusCode).toBe(403);
    }
    const accepted = await app.inject({ method: 'POST', url: '/api/receipts',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'idempotency-key': randomUUID() }, payload });
    expect(accepted.statusCode).toBe(201);
  } finally { await app.close(); db.close(); }
});

test('public demo limits requests and rejects cross-origin writes', async () => {
  const app = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  try {
    const denied = await app.inject({ method: 'POST', url: '/api/sales',
      headers: { origin: 'https://other.example' }, payload: {} });
    expect(denied.statusCode).toBe(403);
    const session = await app.inject({ method: 'POST', url: '/api/demo/session',
      headers: { origin: 'https://test.azhukov-dev.ru' } });
    const cookie = session.cookies[0].value;
    let response = await app.inject('/api/products');
    for (let i = 0; i < 181 && response.statusCode !== 429; i++)
      response = await app.inject({ url: '/api/products', cookies: { expim_demo: cookie } });
    expect(response.statusCode).toBe(429);
    expect((await app.inject('/health')).statusCode).toBe(200);
    expect((await app.inject('/api/products')).statusCode).toBe(200);
  } finally { await app.close(); }
});

test('rejects invalid demo configuration and untrusted local hosts', async () => {
  await expect(buildApp({ demoOrigin: 'https://example.com/path' })).rejects.toThrow('DEMO_ORIGIN');
  await expect(buildApp({ demoOrigin: 'null' })).rejects.toThrow('DEMO_ORIGIN');
  const db = fixture();
  const app = await buildApp({ database: db });
  try {
    expect((await app.inject({ url: '/api/products', headers: { host: 'attacker.example' } })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/products', headers: { host: 'localhost:3000' } })).statusCode).toBe(200);
    const invalid = await app.inject({ method: 'POST', url: '/api/receipts',
      headers: { 'idempotency-key': randomUUID() },
      payload: { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100, unexpected: true } });
    expect(invalid.statusCode).toBe(400);
  } finally { await app.close(); db.close(); }
});

test('public demo returns a capacity error for new sessions', async () => {
  const get = vi.spyOn(DemoSessions.prototype, 'get').mockImplementation(() => { throw new Error('Demo capacity reached'); });
  const app = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  try {
    expect((await app.inject('/api/products')).statusCode).toBe(200);
    const full = await app.inject({ method: 'POST', url: '/api/demo/session', headers: { origin: 'https://test.azhukov-dev.ru' } });
    expect(full.statusCode).toBe(503);
    expect(full.json().error).toContain('заполнено');
  } finally { await app.close(); get.mockRestore(); }
});

test('public demo limits operations per session', async () => {
  const db = fixture();
  const insert = db.prepare('INSERT INTO receipts(product_id,date,quantity,unit_cost) VALUES (1,?,?,?)');
  for (let i = 0; i < 491; i++) insert.run('2026-12-08', 1, 100);
  const get = vi.spyOn(DemoSessions.prototype, 'get').mockReturnValue({ id: 'test', db });
  const app = await buildApp({ demoOrigin: 'https://test.azhukov-dev.ru' });
  try {
    const request = { method: 'POST' as const, url: '/api/receipts',
      headers: { origin: 'https://test.azhukov-dev.ru', 'idempotency-key': randomUUID() },
      payload: { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100 } };
    const saved = await app.inject(request);
    expect(saved.statusCode).toBe(201);
    const replay = await app.inject(request);
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(saved.json());
    const result = await app.inject({ ...request, headers: { ...request.headers, 'idempotency-key': randomUUID() } });
    expect(result.statusCode).toBe(429);
    expect(db.prepare('SELECT COUNT(*) AS n FROM receipts').get()!.n).toBe(495);
  } finally { await app.close(); get.mockRestore(); db.close(); }
});

test('unexpected errors return a safe response', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  app.get('/api/failure', async () => { throw new Error('private details'); });
  try {
    const response = await app.inject('/api/failure');
    expect(response.statusCode).toBe(500);
    expect(response.json().error).toBe('Внутренняя ошибка сервера');
    expect(response.body).not.toContain('private details');
  } finally { await app.close(); db.close(); }
});
