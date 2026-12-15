-- Private cross-device memory for BERSA AI.
-- Each row is visible and mutable only by its authenticated owner.
CREATE TABLE IF NOT EXISTS public.user_ai_memories (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 180000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (user_id, id)
);

ALTER TABLE public.user_ai_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_ai_memories FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_ai_memories FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_ai_memories TO authenticated;

DROP POLICY IF EXISTS "user_ai_memories_owner_only" ON public.user_ai_memories;
CREATE POLICY "user_ai_memories_owner_only"
  ON public.user_ai_memories
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS user_ai_memories_owner_updated_idx
  ON public.user_ai_memories (user_id, updated_at DESC);
