-- BERSA conversation trash pagination index.
-- Separate migration so deployments that already applied migration 0003
-- still receive the performance improvement safely.
CREATE INDEX IF NOT EXISTS idx_bersa_conversations_owner_deleted_updated
ON bersa_conversations (owner_id, deleted_at, updated_at DESC, id DESC);
