import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { initializeDatabase, openDatabase } from '../src/server/database/connection.ts';
import { seed } from '../src/server/database/seed.ts';
import { addOperation } from '../src/server/operations/operations.ts';
import { dashboard } from '../src/server/reports/reports.ts';

test('local database preserves operations across restarts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'expim-test-'));
  const path = join(directory, 'test.sqlite');
  try {
    const first = openDatabase(path);
    try {
      assert.equal(initializeDatabase(first), true);
      seed(first);
      addOperation(first, 'receipt', { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 90000 });
    } finally { first.close(); }
    const reopened = openDatabase(path);
    try {
      assert.equal(initializeDatabase(reopened), false);
      assert.equal(dashboard(reopened).stockValue, 370000);
    } finally { reopened.close(); }
  } finally {
    unlinkSync(path);
    rmdirSync(directory);
  }
});

test('database initialization command is idempotent', () => {
  const directory = mkdtempSync(join(tmpdir(), 'expim-init-test-'));
  const path = join(directory, 'test.sqlite');
  try {
    const initialize = () => spawnSync(process.execPath, ['src/server/database/init.ts'], {
      env: { ...process.env, DATABASE_PATH: path }, encoding: 'utf8'
    });
    expectSuccess(initialize());
    const db = openDatabase(path);
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products').get()!.n, 0);
      db.exec("INSERT INTO products(sku,name) VALUES ('LOCAL-1','Локальный товар')");
      addOperation(db, 'receipt', { productId: 1, date: '2026-12-08', quantity: 1, unitAmount: 90000 });
    }
    finally { db.close(); }
    expectSuccess(initialize());
    const reopened = openDatabase(path);
    try { assert.equal(dashboard(reopened).stockValue, 90000); }
    finally { reopened.close(); }
  } finally { if (existsSync(path)) unlinkSync(path); rmdirSync(directory); }
});

function expectSuccess(result: ReturnType<typeof spawnSync>) {
  assert.equal(result.status, 0, String(result.stderr));
}
