import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from './connection.ts';
import { executeWrite, type WriteCommand } from './writes.ts';

if (!parentPort || typeof workerData.path !== 'string') throw new Error('Не указан файл базы');
const port = parentPort;
const db = openDatabase(workerData.path);
port.on('message', (message: { id: number; command: WriteCommand }) => {
  try { port.postMessage({ id: message.id, result: executeWrite(db, message.command) }); }
  catch (error) {
    port.postMessage({ id: message.id, error: error instanceof Error ? { name: error.constructor.name, message: error.message }
      : { name: 'Error', message: 'Ошибка записи' } });
  }
});
