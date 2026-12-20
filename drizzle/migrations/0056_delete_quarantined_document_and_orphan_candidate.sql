-- Delete a quarantined document and, only when no other document or audit
-- evidence references it, its orphaned discovery-candidate metadata.
CREATE OR REPLACE FUNCTION public.bersa_delete_quarantined_document(
  p_document_id uuid,
  p_dossier_id text,
  p_candidate_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_deleted_document uuid;
  v_deleted_candidate text;
BEGIN
  IF p_document_id IS NULL
    OR p_dossier_id IS NULL
    OR p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_candidate_id IS NULL OR p_candidate_id !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid BERSA quarantine deletion request';
  END IF;

  WITH removed_document AS (
    DELETE FROM public.bersa_ai_extracted_documents
    WHERE document_id = p_document_id
      AND dossier_id = p_dossier_id
      AND candidate_id = p_candidate_id
    RETURNING document_id, dossier_id, candidate_id
  ), removed_candidate AS (
    DELETE FROM public.bersa_ai_source_candidates candidate
    USING removed_document removed
    WHERE candidate.dossier_id = removed.dossier_id
      AND candidate.candidate_id = removed.candidate_id
      AND NOT EXISTS (
        SELECT 1 FROM public.bersa_ai_extracted_documents remaining
        WHERE remaining.dossier_id = candidate.dossier_id
          AND remaining.candidate_id = candidate.candidate_id
          AND NOT EXISTS (
            SELECT 1 FROM removed_document removed_again
            WHERE removed_again.document_id = remaining.document_id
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
  SELECT
    (SELECT document_id FROM removed_document LIMIT 1),
    (SELECT candidate_id FROM removed_candidate LIMIT 1)
  INTO v_deleted_document, v_deleted_candidate;

  RETURN jsonb_build_object(
    'deleted', v_deleted_document IS NOT NULL,
    'documentId', v_deleted_document,
    'candidateDeleted', v_deleted_candidate IS NOT NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_delete_quarantined_document(uuid,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_delete_quarantined_document(uuid,text,text)
  TO service_role;
 THEN
    RAISE EXCEPTION 'Invalid BERSA quarantine deletion request';
  END IF;

  WITH removed_document AS (
    DELETE FROM public.bersa_ai_extracted_documents
    WHERE document_id = p_document_id
      AND dossier_id = p_dossier_id
      AND candidate_id = p_candidate_id
    RETURNING document_id, dossier_id, candidate_id
  ), removed_candidate AS (
    DELETE FROM public.bersa_ai_source_candidates candidate
    USING removed_document removed
    WHERE candidate.dossier_id = removed.dossier_id
      AND candidate.candidate_id = removed.candidate_id
      AND NOT EXISTS (
        SELECT 1 FROM public.bersa_ai_extracted_documents remaining
        WHERE remaining.dossier_id = candidate.dossier_id
          AND remaining.candidate_id = candidate.candidate_id
          AND NOT EXISTS (
            SELECT 1 FROM removed_document removed_again
            WHERE removed_again.document_id = remaining.document_id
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
  SELECT
    (SELECT document_id FROM removed_document LIMIT 1),
    (SELECT candidate_id FROM removed_candidate LIMIT 1)
  INTO v_deleted_document, v_deleted_candidate;

  RETURN jsonb_build_object(
    'deleted', v_deleted_document IS NOT NULL,
    'documentId', v_deleted_document,
    'candidateDeleted', v_deleted_candidate IS NOT NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_delete_quarantined_document(uuid,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_delete_quarantined_document(uuid,text,text)
  TO service_role;
