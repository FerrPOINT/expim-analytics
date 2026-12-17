import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { request } from 'node:http';
import { openDatabase } from '../src/server/database/connection.ts';

const directory = mkdtempSync(join(tmpdir(), 'expim-production-smoke-'));
const database = join(directory, 'test.sqlite');
const secret = join(directory, 'password');
const password = randomBytes(32).toString('base64url');
const origin = 'https://analytics.example';
const env = { ...process.env, NODE_ENV: 'production', DEMO_ORIGIN: undefined, EXAMPLE_MODE: undefined,
  DATABASE_PATH: database, APP_ORIGIN: origin, OPERATOR_USER: 'operator', OPERATOR_PASSWORD_FILE: secret,
  HOST: '127.0.0.1', PORT: '0', SERVE_CLIENT: 'true', APP_REVISION: 'smoke' };
const headers = { host: 'analytics.example', authorization: 'Basic ' + Buffer.from('operator:' + password).toString('base64') };
let child: ChildProcess | undefined;

// Node fetch may replace Host. A reverse proxy must preserve the configured host.
function send(url: string, init: RequestInit = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: init.method, headers: Object.fromEntries(new Headers(init.headers)) }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(Buffer.from(chunk)));
      res.on('end', () => resolve(new Response(Buffer.concat(chunks).toString('utf8'), {
        status: res.statusCode, headers: Object.entries(res.headers).flatMap(([key, value]) =>
          value === undefined ? [] : Array.isArray(value) ? value.map(item => [key, item] as [string, string]) : [[key, value] as [string, string]])
      })));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(init.body as string | undefined);
  });
}

async function start() {
  const process = spawn(globalThis.process.execPath, ['src/server/main.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child = process;
  const lines = createInterface({ input: process.stdout });
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Production startup timed out')), 10000);
      lines.on('line', line => {
        const address = line.match(/Server listening at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
        if (address) { clearTimeout(timer); resolve(address); }
      });
      process.once('error', error => { clearTimeout(timer); reject(error); });
      process.once('exit', code => { clearTimeout(timer); reject(new Error('Production exited: ' + code)); });
    });
  } finally { lines.close(); process.stdout.resume(); process.stderr.resume(); }
}

async function stop() {
  const process = child;
  child = undefined;
  if (!process || process.exitCode !== null || process.signalCode !== null) return;
  const closed = new Promise<void>(resolve => process.once('close', () => resolve()));
  process.kill();
  await closed;
}

try {
  writeFileSync(secret, password, { mode: 0o600 });
  const init = spawnSync(process.execPath, ['src/server/database/init.ts'], { env, encoding: 'utf8' });
  assert.equal(init.status, 0, 'Database initialization failed');
  let base = await start();
  assert.equal((await send(base + '/health')).status, 200);
  assert.equal((await send(base + '/', { headers: { host: 'analytics.example' } })).status, 401);
  const page = await send(base + '/', { headers });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="root">/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  const payload = JSON.stringify({ sku: 'SMOKE-1', name: 'Проверка' });
  const writeHeaders = { ...headers, origin, 'content-type': 'application/json', 'idempotency-key': randomUUID() };
  assert.equal((await send(base + '/api/products', { method: 'POST', headers: { ...writeHeaders, origin: 'https://other.example' }, body: payload })).status, 403);
  const write = () => send(base + '/api/products', { method: 'POST', headers: writeHeaders, body: payload });
  const first = await write();
  assert.equal(first.status, 201);
  assert.deepEqual(await (await write()).json(), await first.json());
  await stop();
  base = await start();
  const dashboard = await (await send(base + '/api/dashboard', { headers })).json();
  assert.equal(dashboard.byProduct[0].sku, 'SMOKE-1');
  await stop();
  const db = openDatabase(database);
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_events').get()!.n, 1);
  } finally { db.close(); }
  console.log('Production smoke check passed');
} finally {
  await stop();
  for (const path of [secret, database]) if (existsSync(path)) unlinkSync(path);
  rmdirSync(directory);
}
