<<<<<<< HEAD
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
=======
CREATE TABLE IF NOT EXISTS engagements (
  id TEXT PRIMARY KEY,
  name TEXT,
  scope_json JSONB,
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS logs (
  id SERIAL PRIMARY KEY,
  eng_id TEXT,
  actor TEXT,
  action TEXT,
  payload JSONB,
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  eng_id TEXT,
  type TEXT,
  status TEXT,
  phase TEXT,
  data JSONB,
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gates (
  id TEXT PRIMARY KEY,
  eng_id TEXT,
  phase TEXT,
  intent JSONB,
  reason TEXT,
  created_at TIMESTAMP DEFAULT now(),
  approved_at TIMESTAMP,
  approved_by TEXT,
  approve_reason TEXT,
  executed_at TIMESTAMP,
  execution_status TEXT
);

CREATE TABLE IF NOT EXISTS exploit_proposals (
  id TEXT PRIMARY KEY,
  eng_id TEXT,
  data JSONB,
  status TEXT DEFAULT 'proposed',
  evidence TEXT,
  created_at TIMESTAMP DEFAULT now(),
  approved_at TIMESTAMP,
  approved_by TEXT,
  approve_reason TEXT,
  executed_at TIMESTAMP
);
>>>>>>> 2cc595f (Initial commit with exploit registry and new README)
