CREATE TABLE returns (
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  date TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  actor TEXT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX returns_sale ON returns(sale_id, id);
CREATE INDEX returns_date ON returns(date, id);
CREATE TABLE return_allocations (
  return_id INTEGER NOT NULL REFERENCES returns(id),
  source_receipt_id INTEGER NOT NULL REFERENCES receipts(id),
  receipt_id INTEGER NOT NULL UNIQUE REFERENCES receipts(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (return_id, source_receipt_id)
);
