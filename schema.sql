PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','core','volunteer')),
  office TEXT CHECK(office IN ('president','vice-president'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
  location TEXT NOT NULL, starts_at TEXT NOT NULL, hours REAL NOT NULL CHECK(hours > 0),
  slots INTEGER NOT NULL CHECK(slots > 0), category TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS registrations (
  event_id INTEGER NOT NULL REFERENCES events(id), user_id INTEGER NOT NULL REFERENCES users(id),
  ticket TEXT NOT NULL UNIQUE, checked_in_at TEXT,
  PRIMARY KEY(event_id,user_id)
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
  assignee INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','in progress','done'))
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, location TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('rescue','drive')), photo BLOB, mime TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','in progress','completed')),
  author INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS subscribers (email TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  dedupe TEXT NOT NULL UNIQUE, attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt INTEGER NOT NULL DEFAULT 0, sent_at TEXT
);
CREATE TABLE IF NOT EXISTS event_media (
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id),
  filename TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS event_media_event ON event_media(event_id);
CREATE TABLE IF NOT EXISTS domains (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS domain_members (
  user_id INTEGER PRIMARY KEY REFERENCES users(id), domain_id INTEGER NOT NULL REFERENCES domains(id),
  position TEXT NOT NULL DEFAULT 'member' CHECK(position IN ('member','lead','poc'))
);
CREATE UNIQUE INDEX IF NOT EXISTS domain_lead ON domain_members(domain_id) WHERE position='lead';
CREATE INDEX IF NOT EXISTS domain_members_domain ON domain_members(domain_id);
CREATE TABLE IF NOT EXISTS directory_contacts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id), phone TEXT, email TEXT
);
CREATE TABLE IF NOT EXISTS rescue_details (
  report_id INTEGER PRIMARY KEY REFERENCES reports(id), domain_id INTEGER NOT NULL REFERENCES domains(id),
  occurred_at TEXT NOT NULL, contribution TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rescue_photos (
  id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES reports(id), mime TEXT NOT NULL, content BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS rescue_photos_report ON rescue_photos(report_id);
CREATE TABLE IF NOT EXISTS social_links (
  platform TEXT PRIMARY KEY CHECK(platform IN ('instagram','facebook','linkedin','youtube','x')),
  url TEXT NOT NULL
);
