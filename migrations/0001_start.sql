CREATE TABLE overlays (
  id TEXT PRIMARY KEY,
  edit_key_hash TEXT NOT NULL,
  geoguessr_id TEXT NOT NULL,
  settings TEXT NOT NULL,
  session_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE players (
  geoguessr_id TEXT PRIMARY KEY,
  snapshot TEXT NOT NULL,
  last_game_at INTEGER NOT NULL,
  next_fetch_at INTEGER NOT NULL,
  failure_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE fonts (
  id TEXT PRIMARY KEY,
  overlay_id TEXT NOT NULL REFERENCES overlays(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX fonts_by_overlay ON fonts(overlay_id);
