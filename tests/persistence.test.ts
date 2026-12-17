import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
      assert.equal(dashboard(reopened).stock.reduce((sum, item) => sum + item.value, 0), 370000);
    } finally { reopened.close(); }
  } finally {
    unlinkSync(path);
    rmdirSync(directory);
  }
});
