-- Once a trained corpus is purged, also remove orphaned discovery-candidate
-- rows. Preserve candidate provenance when another document or a rights
-- evidence/review record still references it.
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

  WITH removed_documents AS (
    DELETE FROM public.bersa_ai_extracted_documents
    WHERE workflow_completed IS TRUE
      AND workflow_corpus_id = p_corpus_id
      AND document_id = ANY(p_document_ids)
    RETURNING document_id, dossier_id, candidate_id
  ), removed_candidates AS (
    DELETE FROM public.bersa_ai_source_candidates candidate
    USING (SELECT DISTINCT dossier_id, candidate_id FROM removed_documents) removed
    WHERE candidate.dossier_id = removed.dossier_id
      AND candidate.candidate_id = removed.candidate_id
      AND NOT EXISTS (
        SELECT 1 FROM public.bersa_ai_extracted_documents remaining
        WHERE remaining.dossier_id = candidate.dossier_id
          AND remaining.candidate_id = candidate.candidate_id
          AND NOT EXISTS (
            SELECT 1 FROM removed_documents removed_document
            WHERE removed_document.document_id = remaining.document_id
          )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.bersa_ai_source_rights_evidence evidence
        WHERE evidence.dossier_id = candidate.dossier_id
          AND evidence.candidate_id = candidate.candidate_id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.bersa_ai_source_rights_reviews review
        WHERE review.dossier_id = candidate.dossier_id
          AND review.candidate_id = candidate.candidate_id
      )
    RETURNING candidate.candidate_id
  )
  SELECT count(*)::integer INTO v_deleted
  FROM removed_documents, (SELECT count(*) FROM removed_candidates) cleanup_result;

  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_delete_training_completed_documents(text,uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_delete_training_completed_documents(text,uuid[])
  TO service_role;
