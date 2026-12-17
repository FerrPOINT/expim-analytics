import type { DatabaseSync } from 'node:sqlite';
import { transaction } from './connection.ts';
import { allocateFifo } from '../operations/fifo.ts';
export function seed(db: DatabaseSync) {
  if (db.prepare('SELECT COUNT(*) AS n FROM products').get()!.n !== 0) return;
  function populate() {
    db.exec(`
      INSERT INTO products VALUES (1,'SKU-A','Товар А'), (2,'SKU-B','Товар Б');
      INSERT INTO marketplace_products VALUES ('Ozon','OZ-A',1),('Wildberries','WB-A',1),
        ('Ozon','OZ-B',2),('Wildberries','WB-B',2);
      INSERT INTO receipts VALUES (1,1,'2026-12-01',1,80000),
        (2,1,'2026-12-03',3,100000),(3,2,'2026-12-04',5,60000);
      INSERT INTO sales VALUES (1,1,'Ozon','2026-12-05',2,150000),
        (2,1,'Wildberries','2026-12-06',1,150000),(3,2,'Ozon','2026-12-07',2,120000);
      INSERT INTO expenses VALUES (1,'commission',30000),(1,'logistics',10000),(1,'advertising',15000),
        (2,'commission',15000),(2,'logistics',5000),(2,'advertising',10000),
        (3,'commission',24000),(3,'logistics',12000),(3,'advertising',8000);
    `);
    allocateFifo(db);
  }
  if (db.isTransaction) populate();
  else transaction(db, populate);
}
