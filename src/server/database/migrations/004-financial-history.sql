CREATE TABLE fifo_revisions (
  id INTEGER PRIMARY KEY,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('receipt','sale')),
  source_id INTEGER NOT NULL,
  request_key TEXT,
  actor TEXT,
  previous_allocations TEXT NOT NULL,
  next_allocations TEXT NOT NULL
);
CREATE INDEX fifo_revisions_sale ON fifo_revisions(sale_id, id);
CREATE TABLE period_closures (
  id INTEGER PRIMARY KEY,
  through_date TEXT NOT NULL UNIQUE,
  actor TEXT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE mapping_revisions (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor TEXT,
  request_key TEXT NOT NULL UNIQUE,
  previous_mappings TEXT NOT NULL,
  next_mappings TEXT NOT NULL
);
