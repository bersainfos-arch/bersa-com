-- BERSA conversation persistence — migration v2
-- Enforce monotonic optimistic-concurrency revisions even if a future
-- repository path issues SQL that bypasses the current application checks.
-- Content updates may keep the old revision (the v1 AFTER trigger increments
-- it) or increment it exactly once in the same statement.
-- Metadata-only updates may not alter the revision.

CREATE TRIGGER IF NOT EXISTS trg_bersa_conversations_revision_guard
BEFORE UPDATE ON bersa_conversations
WHEN
  NEW.revision < OLD.revision
  OR NEW.revision > OLD.revision + 1
  OR (
    NEW.title = OLD.title
    AND NEW.payload_json = OLD.payload_json
    AND NEW.revision <> OLD.revision
  )
BEGIN
  SELECT RAISE(ABORT, 'conversation revision must advance exactly once with content');
END;
