PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS marketplace_products (
  marketplace TEXT NOT NULL CHECK (marketplace IN ('Ozon','Wildberries')),
  external_id TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  PRIMARY KEY (marketplace, external_id),
  UNIQUE (marketplace, product_id)
);
CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  date TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0)
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  marketplace TEXT NOT NULL CHECK (marketplace IN ('Ozon','Wildberries')),
  date TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0)
);
CREATE TABLE IF NOT EXISTS expenses (
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('commission','logistics','advertising')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (sale_id, category)
);
CREATE TABLE IF NOT EXISTS allocations (
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  receipt_id INTEGER NOT NULL REFERENCES receipts(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (sale_id, receipt_id)
);
CREATE INDEX IF NOT EXISTS receipts_fifo ON receipts(product_id, date, id);
CREATE INDEX IF NOT EXISTS sales_fifo ON sales(product_id, date, id);
CREATE INDEX IF NOT EXISTS allocations_receipt ON allocations(receipt_id);
