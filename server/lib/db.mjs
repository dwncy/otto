/**
 * The single source of truth — a SQLite file (PRD Section 06).
 *
 * The Express server owns tasks, plans, artifacts, jobs, dossier entries, and
 * the event ledger. The web app is just a client. We use better-sqlite3, which
 * installs and runs cleanly in this Node 22 environment (verified at build
 * time). If it ever failed to build, the same interface could be backed by
 * node:sqlite (Node 22+ built-in) without touching callers.
 */

import Database from "better-sqlite3"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  kind        TEXT NOT NULL,
  energy      TEXT NOT NULL,
  minutes     INTEGER NOT NULL,
  due         TEXT,
  status      TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  completed_at INTEGER,
  -- actuals (P3/P4): when a focus/plan block records real time spent
  actual_minutes INTEGER,
  snooze_count   INTEGER NOT NULL DEFAULT 0,
  recurring   TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  status      TEXT NOT NULL,           -- queued|running|delivered|approved|binned|failed
  input       TEXT NOT NULL,           -- JSON
  result      TEXT,                    -- JSON
  error       TEXT,
  thread_id   TEXT,                    -- Codex thread continuity (revisions)
  parent_id   TEXT,                    -- follow-up jobs (revise on same thread)
  attempts    INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after   INTEGER NOT NULL DEFAULT 0, -- backoff: don't run before this ts
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  delivered_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

CREATE TABLE IF NOT EXISTS artifacts (
  id          TEXT PRIMARY KEY,
  job_id      TEXT,
  type        TEXT NOT NULL,           -- delegation type
  title       TEXT NOT NULL,
  path        TEXT NOT NULL,           -- file in OttoDesk
  margin_note TEXT,                    -- Otto's assumptions/flags
  status      TEXT NOT NULL,           -- delivered|approved|binned|failed
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  date        TEXT PRIMARY KEY,        -- YYYY-MM-DD, one plan per day (idempotent)
  blocks      TEXT NOT NULL,           -- JSON array of blocks
  intro       TEXT,                    -- Otto's voice intro
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id          TEXT PRIMARY KEY,        -- stable per feed UID
  feed        TEXT NOT NULL,
  title       TEXT NOT NULL,
  start       INTEGER NOT NULL,        -- epoch ms
  end         INTEGER NOT NULL,
  date        TEXT NOT NULL            -- YYYY-MM-DD for quick lookup
);

CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);

CREATE TABLE IF NOT EXISTS dossier (
  id          TEXT PRIMARY KEY,
  observation TEXT NOT NULL,
  kind        TEXT NOT NULL,           -- energy|estimate|recurrence|flake|note
  status      TEXT NOT NULL,           -- proposed|confirmed|dismissed
  provenance  TEXT,                    -- which reflection, when
  weight      REAL NOT NULL DEFAULT 1, -- relevance weight
  created_at  INTEGER NOT NULL,
  confirmed_at INTEGER
);

-- The audit ledger: every state-changing action (tool intents, approvals).
CREATE TABLE IF NOT EXISTS ledger (
  id          TEXT PRIMARY KEY,
  action      TEXT NOT NULL,
  detail      TEXT,                    -- JSON
  source      TEXT NOT NULL,           -- web|telegram|study|reflection|scheduler
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat (
  id          TEXT PRIMARY KEY,
  day         TEXT NOT NULL,           -- one resumed thread per day
  role        TEXT NOT NULL,           -- user|otto
  text        TEXT NOT NULL,
  actions     TEXT,                    -- JSON of executed tool intents
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

export function openDb(path = process.env.OTTO_DB ?? "./data/otto.db") {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  db.pragma("journal_mode = WAL")
  db.pragma("foreign_keys = ON")
  db.exec(SCHEMA)
  return db
}
