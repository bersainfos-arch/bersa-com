-- BERSA conversation persistence — migration v3
-- Soft deletion keeps an owner-scoped tombstone in the same keyset timeline.
-- Conversation content remains stored for recovery/audit; list clients use
-- deletedAt to suppress stale local copies on every device.

ALTER TABLE bersa_conversations ADD COLUMN deleted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_bersa_conversations_owner_updated
ON bersa_conversations (owner_id, updated_at DESC, id DESC);

-- Keep owner-scoped trash scans efficient as deleted history grows.
CREATE INDEX IF NOT EXISTS idx_bersa_conversations_owner_deleted_updated
ON bersa_conversations (owner_id, deleted_at, updated_at DESC, id DESC);
