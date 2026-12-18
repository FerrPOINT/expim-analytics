CREATE TABLE source_records (
  id INTEGER PRIMARY KEY,
  marketplace TEXT NOT NULL CHECK (marketplace IN ('Ozon','Wildberries')),
  account TEXT NOT NULL,
  external_id TEXT NOT NULL,
  date TEXT NOT NULL,
  present INTEGER NOT NULL DEFAULT 1 CHECK (present IN (0,1)),
  UNIQUE (marketplace, account, external_id)
);
CREATE TABLE source_versions (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES source_records(id),
  fingerprint TEXT NOT NULL,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX source_versions_record ON source_versions(source_id, id);
CREATE TABLE source_reconciliations (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES source_records(id),
  version_id INTEGER NOT NULL REFERENCES source_versions(id),
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  expected_revenue INTEGER NOT NULL CHECK (expected_revenue >= 0),
  expected_expenses INTEGER NOT NULL CHECK (expected_expenses >= 0),
  actor TEXT,
  request_key TEXT NOT NULL UNIQUE,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX source_reconciliations_record ON source_reconciliations(source_id, id);
CREATE TABLE source_report_checks (
  id INTEGER PRIMARY KEY,
  marketplace TEXT NOT NULL CHECK (marketplace IN ('Ozon','Wildberries')),
  account TEXT NOT NULL,
  report_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  expected TEXT NOT NULL,
  actual TEXT NOT NULL,
  matches INTEGER NOT NULL CHECK (matches IN (0,1)),
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX source_report_checks_report ON source_report_checks(marketplace, account, report_id, id);
