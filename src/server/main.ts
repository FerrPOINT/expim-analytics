import { initializeDatabase, openDatabase, schemaVersion } from './database/connection.ts';
import { seed } from './database/seed.ts';
import { buildApp } from './app.ts';
import { readOperatorAccess } from './access.ts';
import { isAbsolute } from 'node:path';
import { isIP } from 'node:net';

const demoOrigin = process.env.DEMO_ORIGIN;
const trustedProxies = process.env.TRUSTED_PROXY_IPS?.split(',').map(ip => ip.trim()).filter(Boolean) ?? [];
if (trustedProxies.some(ip => !isIP(ip))) throw new Error('TRUSTED_PROXY_IPS must contain only explicit IP addresses');
const example = process.env.EXAMPLE_MODE === 'true';
if (example && demoOrigin) throw new Error('EXAMPLE_MODE cannot be combined with DEMO_ORIGIN');
if (example && process.env.NODE_ENV === 'production') throw new Error('Example mode is unavailable in production');
const access = process.env.NODE_ENV === 'production' && !demoOrigin ? readOperatorAccess(process.env) : undefined;
if (access && (!process.env.DATABASE_PATH || !isAbsolute(process.env.DATABASE_PATH)))
  throw new Error('Production requires an absolute DATABASE_PATH');
const db = demoOrigin ? undefined : openDatabase(example ? ':memory:' : process.env.DATABASE_PATH ?? 'data/expim.sqlite');
if (db && example) initializeDatabase(db, seed);
if (db && Number(db.prepare('PRAGMA user_version').get()!.user_version) !== schemaVersion)
  throw new Error('Run npm run db:init before starting the server');
const app = await buildApp({ database: db, demoOrigin, access, exampleData: example, trustedProxies,
  serveClient: process.env.SERVE_CLIENT === 'true', logger: true });
app.addHook('onClose', async () => { db?.close(); });
await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? '127.0.0.1' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { void app.close(); });
}
