-- BERSA conversation persistence — migration v2
-- Replace the v1 AFTER trigger with a strict guard. The repository performs
-- revision = revision + 1 in the same UPDATE as the content and timestamp.
-- Requiring that exact transition prevents silent stale writes, revision jumps,
-- rollback and metadata-only revision tampering.

DROP TRIGGER IF EXISTS trg_bersa_conversations_revision;

CREATE TRIGGER IF NOT EXISTS trg_bersa_conversations_revision_guard
BEFORE UPDATE ON bersa_conversations
WHEN
  (
    NEW.title <> OLD.title
    OR NEW.payload_json <> OLD.payload_json
  ) AND NEW.revision <> OLD.revision + 1
  OR (
    NEW.title = OLD.title
    AND NEW.payload_json = OLD.payload_json
    AND NEW.revision <> OLD.revision
  )
BEGIN
  SELECT RAISE(ABORT, 'conversation revision must advance exactly once with content');
END;
