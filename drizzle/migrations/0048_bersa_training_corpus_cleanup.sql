-- Associate every completed quarantine import with the exact durable corpus.
-- This lets the training job purge its source documents only after a successful
-- candidate build, while failed training leaves all source files recoverable.
ALTER TABLE public.bersa_ai_extracted_documents
  ADD COLUMN IF NOT EXISTS workflow_corpus_id text;

ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_workflow_corpus_id_check;

ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_workflow_corpus_id_check
  CHECK (workflow_corpus_id IS NULL OR workflow_corpus_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$');

CREATE INDEX IF NOT EXISTS idx_bersa_ai_extracted_documents_training_cleanup
  ON public.bersa_ai_extracted_documents (workflow_corpus_id, created_at)
  WHERE workflow_completed IS TRUE AND workflow_corpus_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.bersa_list_training_completed_documents(p_corpus_id text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'documentId', document_id,
    'dossierId', dossier_id,
    'candidateId', candidate_id,
    'sha256', sha256,
    'storagePath', storage_path,
    'originalStoragePath', original_storage_path
  ) ORDER BY created_at), '[]'::jsonb)
  FROM public.bersa_ai_extracted_documents
  WHERE workflow_completed IS TRUE
    AND workflow_corpus_id = p_corpus_id;
$$;

CREATE OR REPLACE FUNCTION public.bersa_delete_training_completed_documents(
  p_corpus_id text,
  p_document_ids uuid[]
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_deleted integer;
BEGIN
  IF p_corpus_id IS NULL OR p_corpus_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$'
    OR p_document_ids IS NULL OR cardinality(p_document_ids) < 1
    OR cardinality(p_document_ids) > 500 THEN
    RAISE EXCEPTION 'Invalid BERSA training cleanup request';
  END IF;

  DELETE FROM public.bersa_ai_extracted_documents
  WHERE workflow_completed IS TRUE
    AND workflow_corpus_id = p_corpus_id
    AND document_id = ANY(p_document_ids);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_list_training_completed_documents(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_list_training_completed_documents(text)
  TO service_role;

REVOKE ALL ON FUNCTION public.bersa_delete_training_completed_documents(text,uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_delete_training_completed_documents(text,uuid[])
  TO service_role;

GRANT UPDATE (workflow_corpus_id)
  ON TABLE public.bersa_ai_extracted_documents
  TO service_role;
