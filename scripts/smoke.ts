import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const child = spawn(process.execPath, ['src/server/main.ts'], {
  env: { ...process.env, DEMO_ORIGIN: 'http://127.0.0.1:31987', HOST: '127.0.0.1', PORT: '31987', SERVE_CLIENT: 'true' },
  stdio: ['ignore', 'pipe', 'pipe']
});
const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
try {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 10000);
    child.stdout.once('data', () => { clearTimeout(timer); resolve(); });
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code)); });
  });
  const base = 'http://127.0.0.1:31987';
  assert.equal((await fetch(base)).status, 200);
  const response = await fetch(base + '/api/dashboard');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).totals.profit, 161000);
  assert.equal((await fetch(base + '/health')).status, 200);
  console.log('Smoke check passed');
} finally {
  child.kill();
  await exited;
}
