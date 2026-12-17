import { initializeDatabase, openDatabase, schemaVersion } from './database/connection.ts';
import { seed } from './database/seed.ts';
import { buildApp } from './app.ts';

const demoOrigin = process.env.DEMO_ORIGIN;
const example = process.env.EXAMPLE_MODE === 'true';
if (example && demoOrigin) throw new Error('EXAMPLE_MODE cannot be combined with DEMO_ORIGIN');
const db = demoOrigin ? undefined : openDatabase(example ? ':memory:' : process.env.DATABASE_PATH ?? 'data/expim.sqlite');
if (db && example) initializeDatabase(db, seed);
if (db && Number(db.prepare('PRAGMA user_version').get()!.user_version) !== schemaVersion)
  throw new Error('Run npm run db:init before starting the server');
const app = await buildApp({ database: db, demoOrigin, exampleData: example, serveClient: process.env.SERVE_CLIENT === 'true', logger: true });
app.addHook('onClose', async () => { db?.close(); });
await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? '127.0.0.1' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { void app.close(); });
}
