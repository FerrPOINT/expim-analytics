import { expect, test } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import config from '../vite.config.ts';
import { buildApp } from '../src/server/app.ts';
import { fixture } from './fixture.ts';

test('the development proxy preserves the browser host for writes', async () => {
  const db = fixture();
  const app = await buildApp({ database: db });
  let vite: ViteDevServer | undefined;
  try {
    const target = await app.listen({ host: '127.0.0.1', port: 0 });
    const proxy = config.server?.proxy?.['/api'];
    if (!proxy || typeof proxy === 'string') throw new Error('API proxy configuration is required');
    vite = await createServer({
      configFile: false, root: 'src/client', logLevel: 'silent', appType: 'custom',
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { host: '127.0.0.1', port: 0, strictPort: true, proxy: { '/api': { ...proxy, target } } }
    });
    await vite.listen();
    const port = (vite.httpServer!.address() as AddressInfo).port;
    const origin = 'http://127.0.0.1:' + port;
    const appModule = await fetch(origin + '/App.tsx');
    expect(appModule.status).toBe(200);
    const source = await appModule.text();
    expect(source).toContain('/data/client.ts');
    const clientModule = await fetch(origin + '/data/client.ts');
    expect(clientModule.status).toBe(200);
    expect(await clientModule.text()).toContain('getDashboard');
    const response = await fetch(origin + '/api/receipts', {
      method: 'POST', headers: { origin, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 100 })
    });
    expect(response.status).toBe(201);
  } finally { await vite?.close(); await app.close(); db.close(); }
}, 20000);
