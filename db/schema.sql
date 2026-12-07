-- Conclave Wissenspool. Gemeinsamer Zustand aller Agenten.
-- In n8n teilen sich getrennte Workflow-Ausfuehrungen diesen Zustand ueber Postgres.

CREATE TABLE IF NOT EXISTS engagements (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  scope_json    JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS phases (
  engagement_id TEXT NOT NULL REFERENCES engagements(id),
  phase         TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | active | done
  PRIMARY KEY (engagement_id, phase)
);

CREATE TABLE IF NOT EXISTS tasks (
  id            TEXT PRIMARY KEY,
  engagement_id TEXT NOT NULL REFERENCES engagements(id),
  phase         TEXT NOT NULL,
  tool          TEXT NOT NULL,
  host          TEXT NOT NULL,
  port          INTEGER,
  action        TEXT NOT NULL DEFAULT 'recon',
  rationale     TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | running | done | needs_approval | error
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS findings (
  id            TEXT PRIMARY KEY,
  engagement_id TEXT NOT NULL REFERENCES engagements(id),
  phase         TEXT NOT NULL,
  source_task   TEXT,
  node_id       TEXT,
  title         TEXT NOT NULL,
  detail        TEXT,
  severity      TEXT NOT NULL DEFAULT 'info',     -- info | low | medium | high | critical
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pentesting Task Tree. Bildet den Zustand als Baum ab (Ziel, Host, Dienst,
-- Aufgabe), damit der Lead strukturiert plant und den Kontext nicht verliert.
CREATE TABLE IF NOT EXISTS tree_nodes (
  id            TEXT PRIMARY KEY,
  engagement_id TEXT NOT NULL REFERENCES engagements(id),
  parent        TEXT,
  kind          TEXT NOT NULL,                    -- goal | host | service | task
  label         TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | active | done | needs_approval | error
  ref           TEXT,                             -- optional: Task-ID bei kind=task
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit (
  id            BIGSERIAL PRIMARY KEY,
  engagement_id TEXT,
  ts            TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor         TEXT,
  kind          TEXT,
  payload       JSONB
);
