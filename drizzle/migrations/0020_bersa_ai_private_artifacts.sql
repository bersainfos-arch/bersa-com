-- Dedicated private storage for BERSA-LM model artifacts and approved corpus batches.
-- This bucket is separate from existing user-content buckets.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'bersa-ai-private-artifacts',
  'bersa-ai-private-artifacts',
  false,
  536870912,
  ARRAY[
    'application/octet-stream',
    'application/json',
    'text/plain',
    'text/html',
    'application/pdf'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Restrictive policy: even a future broad authenticated storage policy cannot
-- expose this bucket to browser sessions. The trusted server service-role
-- client can access it; service_role bypasses Supabase Storage RLS.
DROP POLICY IF EXISTS "bersa_ai_artifacts_deny_client_access" ON storage.objects;
CREATE POLICY "bersa_ai_artifacts_deny_client_access"
  ON storage.objects
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (bucket_id <> 'bersa-ai-private-artifacts')
  WITH CHECK (bucket_id <> 'bersa-ai-private-artifacts');
