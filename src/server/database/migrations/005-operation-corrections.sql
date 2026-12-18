CREATE TABLE operation_corrections (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('receipt','sale')),
  record_id INTEGER NOT NULL,
  previous_data TEXT NOT NULL,
  next_data TEXT NOT NULL,
  request_key TEXT NOT NULL UNIQUE,
  actor TEXT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX operation_corrections_record ON operation_corrections(kind, record_id, id);
