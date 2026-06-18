-- SQLite schema for the Agent Memory Engine.
-- Designed to port cleanly to Postgres: TEXT ids (uuid/nanoid), ISO-8601
-- timestamps as TEXT (swap to TIMESTAMPTZ in PG), JSON stored as TEXT
-- (swap to JSONB in PG), explicit FKs, and CHECK constraints for enums.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts(id),
  name        TEXT NOT NULL,
  email       TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts(id),
  user_id     TEXT NOT NULL REFERENCES users(id),
  title       TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id),
  role             TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content          TEXT NOT NULL,
  metadata         TEXT,            -- JSON
  created_at       TEXT NOT NULL
);

-- Single table for the whole memory lifecycle; `status` is the state machine.
CREATE TABLE IF NOT EXISTS memories (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts(id),
  user_id            TEXT NOT NULL REFERENCES users(id),
  conversation_id    TEXT REFERENCES conversations(id),
  source_message_id  TEXT REFERENCES messages(id),
  category           TEXT NOT NULL CHECK (category IN
                       ('preference','fact','goal','risk','commitment','constraint')),
  canonical_text     TEXT NOT NULL,
  source_quote       TEXT,
  confidence         REAL NOT NULL,
  rationale          TEXT,
  status             TEXT NOT NULL CHECK (status IN
                       ('candidate','approved','archived','rejected','deleted')),
  superseded_by      TEXT REFERENCES memories(id),
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  last_used_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_memories_user_status
  ON memories(user_id, status);

-- Append-only audit trail. Never updated or deleted.
CREATE TABLE IF NOT EXISTS memory_events (
  id               TEXT PRIMARY KEY,
  memory_id        TEXT NOT NULL REFERENCES memories(id),
  type             TEXT NOT NULL CHECK (type IN
                     ('created','approved','edited','archived','rejected',
                      'deleted','restored','used')),
  detail           TEXT,           -- JSON
  conversation_id  TEXT,
  created_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_events_memory
  ON memory_events(memory_id, created_at);
