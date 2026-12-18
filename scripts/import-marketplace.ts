import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { openDatabase, schemaVersion } from '../src/server/database/connection.ts';
import { fetchOzon, fetchWildberries } from '../src/server/marketplaces/clients.ts';
import { stageImport } from '../src/server/marketplaces/staging.ts';

const [marketplace, from, to] = process.argv.slice(2);
const { DATABASE_PATH, MARKETPLACE_ACCOUNT, MARKETPLACE_IMPORT_ENABLED, OZON_CLIENT_ID, OZON_API_KEY, WB_API_TOKEN } = process.env;
if (MARKETPLACE_IMPORT_ENABLED !== '1' || !DATABASE_PATH || !isAbsolute(DATABASE_PATH) || !existsSync(DATABASE_PATH) ||
    !MARKETPLACE_ACCOUNT || !from || !to || (marketplace !== 'Ozon' && marketplace !== 'Wildberries') ||
    (marketplace === 'Ozon' ? !OZON_CLIENT_ID || !OZON_API_KEY : !WB_API_TOKEN)) {
  console.error('Укажите MARKETPLACE_IMPORT_ENABLED=1, абсолютный DATABASE_PATH существующей базы, MARKETPLACE_ACCOUNT, ключи площадки и аргументы Ozon|Wildberries YYYY-MM-DD YYYY-MM-DD.');
  process.exitCode = 1;
} else {
  const db = openDatabase(DATABASE_PATH);
  try {
    if (db.prepare('PRAGMA user_version').get()!.user_version !== schemaVersion) throw new Error('Сначала примените миграции базы');
    const result = marketplace === 'Ozon' ? await fetchOzon(from, to, { clientId: OZON_CLIENT_ID!, apiKey: OZON_API_KEY! })
      : await fetchWildberries(from, to, WB_API_TOKEN!);
    console.log(JSON.stringify(stageImport(db, marketplace, MARKETPLACE_ACCOUNT, result)));
    if (result.checks.some(c => !c.matches)) process.exitCode = 2;
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Ошибка импорта');
    process.exitCode = 1;
  } finally { db.close(); }
}
