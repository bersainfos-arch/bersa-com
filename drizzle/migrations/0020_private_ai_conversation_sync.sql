-- Private, cross-device BERSA AI conversation history.
-- Each conversation belongs to exactly one authenticated Supabase user.
-- Local browser history remains the recovery source until the API is integrated.
CREATE TABLE IF NOT EXISTS public.user_ai_conversations (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL CHECK (char_length(id) BETWEEN 1 AND 128),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  messages jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(messages) = 'array')
    CHECK (pg_column_size(messages) <= 262144),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

ALTER TABLE public.user_ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_ai_conversations FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_ai_conversations FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_ai_conversations TO authenticated;

DROP POLICY IF EXISTS "user_ai_conversations_owner_only" ON public.user_ai_conversations;
CREATE POLICY "user_ai_conversations_owner_only"
  ON public.user_ai_conversations
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS user_ai_conversations_owner_updated_idx
  ON public.user_ai_conversations (user_id, updated_at DESC);
