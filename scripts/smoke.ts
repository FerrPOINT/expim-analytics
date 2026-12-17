import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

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
