import type { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { addProduct, updateMappings } from '../catalog/products.ts';
import { addOperation, correctOperation } from '../operations/operations.ts';
import { closePeriod } from '../operations/history.ts';
import { addReturn } from '../operations/returns.ts';
import { applySource, reconcileSource } from '../marketplaces/staging.ts';
import { ConflictError, InputError, NotFoundError } from '../domain/errors.ts';

type Args<F> = F extends (db: DatabaseSync, ...args: infer A) => unknown ? A : never;
type Command<T extends string, F> = { type: T; args: Args<F> };
export type WriteCommand =
  | Command<'product', typeof addProduct> | Command<'mappings', typeof updateMappings>
  | Command<'operation', typeof addOperation> | Command<'correction', typeof correctOperation>
  | Command<'closure', typeof closePeriod> | Command<'return', typeof addReturn>
  | Command<'reconcile', typeof reconcileSource> | Command<'apply', typeof applySource>;
export type Write = (db: DatabaseSync, command: WriteCommand) => Promise<{ id: number }>;

export function executeWrite(db: DatabaseSync, command: WriteCommand) {
  switch (command.type) {
    case 'product': return addProduct(db, ...command.args);
    case 'mappings': return updateMappings(db, ...command.args);
    case 'operation': return addOperation(db, ...command.args);
    case 'correction': return correctOperation(db, ...command.args);
    case 'closure': return closePeriod(db, ...command.args);
    case 'return': return addReturn(db, ...command.args);
    case 'reconcile': return reconcileSource(db, ...command.args);
    case 'apply': return applySource(db, ...command.args);
  }
}

// File-backed writes run on one worker so a FIFO rebuild does not block HTTP
// reads. In-memory demo databases remain owned by their session.
export function createWriter(database?: DatabaseSync) {
  const path = database?.prepare('PRAGMA database_list').all().find(row => row.name === 'main')?.file;
  const worker = typeof path === 'string' && path ? new Worker(new URL('./write-worker.ts', import.meta.url), { workerData: { path } }) : undefined;
  let next = 0;
  let failure: Error | undefined;
  const pending = new Map<number, { resolve: (value: { id: number }) => void; reject: (error: Error) => void }>();
  const fail = (error: Error) => {
    failure = error;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  worker?.on('error', fail);
  worker?.on('exit', () => fail(new Error('Процесс записи остановлен')));
  worker?.on('message', (message: { id: number; result?: { id: number }; error?: { name: string; message: string } }) => {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) {
      const { name, message: detail } = message.error;
      const error = name === 'ConflictError' ? new ConflictError(detail) : name === 'InputError' ? new InputError(detail)
        : name === 'NotFoundError' ? new NotFoundError(detail) : new Error(detail);
      request.reject(error);
    } else if (message.result) request.resolve(message.result);
    else request.reject(new Error('Некорректный ответ процесса записи'));
  });
  const write: Write = async (db, command) => {
    if (!worker) return executeWrite(db, command);
    if (failure) throw failure;
    const id = ++next;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try { worker.postMessage({ id, command }); }
      catch (error) { pending.delete(id); reject(error); }
    });
  };
  return { write, close: async () => { if (worker) await worker.terminate(); } };
}
