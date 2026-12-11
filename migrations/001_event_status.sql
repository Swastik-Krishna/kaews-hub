ALTER TABLE events ADD COLUMN status TEXT NOT NULL DEFAULT 'upcoming'
  CHECK(status IN ('upcoming','completed','cancelled'));

UPDATE events SET status='completed'
WHERE julianday(starts_at)+hours/24.0<=julianday('now')
  AND (
    EXISTS (SELECT 1 FROM registrations WHERE event_id=events.id AND checked_in_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM event_media WHERE event_id=events.id)
  );

UPDATE users SET role='admin' WHERE office IN ('president','vice-president') AND role!='admin';
