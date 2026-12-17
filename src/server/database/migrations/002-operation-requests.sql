CREATE TABLE operation_requests (
  request_key TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  operation_id INTEGER NOT NULL
);
