CREATE TABLE google_forms (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('recruitment','event','feedback','other')),
  url TEXT NOT NULL,
  opens_at TEXT NOT NULL,
  closes_at TEXT NOT NULL CHECK(closes_at > opens_at),
  audience TEXT NOT NULL DEFAULT 'public'
);
ALTER TABLE notices ADD COLUMN audience TEXT NOT NULL DEFAULT 'public';
ALTER TABLE notices ADD COLUMN meet_url TEXT;

CREATE TABLE donation_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  upi_id TEXT NOT NULL,
  payee TEXT NOT NULL
);
