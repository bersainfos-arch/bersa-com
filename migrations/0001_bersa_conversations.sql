-- BERSA conversation persistence — D1 schema v1
-- Apply only after provisioning a BERSA-controlled D1 database.
-- The Worker must derive owner_id from authenticateBersaWorkerRequest(), never request JSON.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS bersa_conversations (
  id TEXT NOT NULL CHECK (length(id) BETWEEN 1 AND 128),
  owner_id TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 256),
  title TEXT NOT NULL DEFAULT '' CHECK (length(title) <= 300),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (owner_id, id),
  CHECK (length(CAST(payload_json AS BLOB)) <= 262144)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_bersa_conversations_owner_updated
  ON bersa_conversations(owner_id, updated_at DESC, id);

-- Prevent accidental owner reassignment and creation-time rewriting.
CREATE TRIGGER IF NOT EXISTS trg_bersa_conversations_immutable_identity
BEFORE UPDATE ON bersa_conversations
WHEN NEW.owner_id <> OLD.owner_id OR NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'conversation identity is immutable');
END;

-- Every update increments the optimistic-concurrency revision and timestamp.
CREATE TRIGGER IF NOT EXISTS trg_bersa_conversations_revision
AFTER UPDATE OF title, payload_json ON bersa_conversations
WHEN NEW.revision = OLD.revision
BEGIN
  UPDATE bersa_conversations
     SET revision = OLD.revision + 1,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
   WHERE owner_id = OLD.owner_id AND id = OLD.id;
END;
