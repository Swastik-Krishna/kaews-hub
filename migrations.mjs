import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

export function applyMigrations(db, directory, transaction) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE name=?');
  const record = db.prepare('INSERT INTO schema_migrations(name) VALUES(?)');
  const files = readdirSync(directory).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  for (const name of files) {
    transaction(() => {
      if (applied.get(name)) return;
      db.exec(readFileSync(join(directory,name),'utf8'));
      record.run(name);
    });
  }
}
