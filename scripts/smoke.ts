import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const child = spawn(process.execPath, ['src/server/start.ts'], {
  env: { ...process.env, DEMO_ORIGIN: 'http://localhost', HOST: '127.0.0.1', PORT: '0' },
  stdio: ['ignore', 'pipe', 'pipe']
});
const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
const lines = createInterface({ input: child.stdout });
try {
  const base = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 10000);
    lines.on('line', line => {
      const address = line.match(/Server listening at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (address) { clearTimeout(timer); resolve(address); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code)); });
  });
  const root = await fetch(base);
  assert.equal(root.status, 200);
  assert.match(await root.text(), /<div id="root">/);
  const response = await fetch(base + '/api/dashboard');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).totals.profit, 161000);
  assert.equal(response.headers.getSetCookie().length, 0);
  const session = await fetch(base + '/api/demo/session', { method: 'POST', headers: { origin: 'http://localhost' } });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie()[0].split(';')[0];
  const headers = { origin: 'http://localhost', cookie, 'content-type': 'application/json', 'idempotency-key': randomUUID() };
  const body = JSON.stringify({ productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 10000 });
  const write = () => fetch(base + '/api/receipts', { method: 'POST', headers, body });
  const first = await write();
  assert.equal(first.status, 201);
  const replay = await write();
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), await first.json());
  const receipts = await fetch(base + '/api/receipts', { headers: { cookie } });
  assert.equal((await receipts.json()).total, 4);
  assert.equal((await fetch(base + '/health')).status, 200);
  const denied = await fetch(base + '/api/receipts', {
    method: 'POST', headers: { origin: 'https://other.example', 'content-type': 'application/json' }, body: '{}'
  });
  assert.equal(denied.status, 403);
  console.log('Smoke check passed');
} finally {
  child.kill();
  await closed;
  lines.close();
}
