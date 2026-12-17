import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { transaction } from '../database/connection.ts';
import { ConflictError } from '../domain/errors.ts';

export function withRequest(db: DatabaseSync, key: string | undefined, values: unknown[], create: () => number) {
  const fingerprint = createHash('sha256').update(JSON.stringify(values)).digest('hex');
  return transaction(db, () => {
    if (key) {
      const previous = db.prepare('SELECT fingerprint, operation_id FROM operation_requests WHERE request_key = ?')
        .get(key) as { fingerprint: string; operation_id: number } | undefined;
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new ConflictError('Ключ запроса уже использован для другой операции');
        return { id: previous.operation_id };
      }
    }
    const id = create();
    if (key) db.prepare('INSERT INTO operation_requests(request_key, fingerprint, operation_id) VALUES (?,?,?)')
      .run(key, fingerprint, id);
    return { id };
  });
}
