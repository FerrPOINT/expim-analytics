CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('product','receipt','sale')),
  record_id INTEGER NOT NULL,
  request_key TEXT NOT NULL UNIQUE
);
CREATE INDEX sales_report_date ON sales(date, id);
CREATE INDEX receipts_report_date ON receipts(date, id);
