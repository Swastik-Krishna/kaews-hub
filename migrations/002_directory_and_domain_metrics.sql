ALTER TABLE directory_contacts ADD COLUMN show_phone INTEGER NOT NULL DEFAULT 0 CHECK(show_phone IN (0,1));
ALTER TABLE directory_contacts ADD COLUMN show_email INTEGER NOT NULL DEFAULT 0 CHECK(show_email IN (0,1));

CREATE TABLE directory_changes (
  id INTEGER PRIMARY KEY,
  domain_id INTEGER REFERENCES domains(id),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX directory_changes_domain ON directory_changes(domain_id,id DESC);

CREATE TABLE domain_metrics (
  domain_id INTEGER PRIMARY KEY REFERENCES domains(id),
  events INTEGER CHECK(events >= 0),
  members INTEGER CHECK(members >= 0),
  rescues INTEGER CHECK(rescues >= 0)
);

UPDATE domains SET name='General Volunteer' WHERE slug='general-volunteer' AND name='General Volunteers';
UPDATE domains SET name='Graphic Designing' WHERE slug='graphic-design' AND name='Graphic Design';
UPDATE domains SET name='PR' WHERE slug='pr' AND name='Public Relations';
