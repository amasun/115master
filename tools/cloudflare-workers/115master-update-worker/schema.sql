CREATE TABLE IF NOT EXISTS update_events (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  anon_hash TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  country TEXT NOT NULL DEFAULT 'UNKNOWN',
  PRIMARY KEY (day, kind, anon_hash)
);

CREATE INDEX IF NOT EXISTS idx_update_events_day ON update_events(day);
