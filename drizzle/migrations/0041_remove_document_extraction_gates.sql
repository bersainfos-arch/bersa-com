-- BERSA-LM: technical document validation is not gated by OCR length,
-- OCR completeness, legal-review status, or the presence of an older original copy.
-- The extracted object must still exist and carry a valid SHA-256 digest.
DROP TRIGGER IF EXISTS bersa_revoke_document_training_on_rights_change
  ON public.bersa_ai_source_rights_reviews;
DROP FUNCTION IF EXISTS public.bersa_revoke_document_training_on_rights_change();

CREATE OR REPLACE FUNCTION public.bersa_mark_extracted_document_validated(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_document public.bersa_ai_extracted_documents%ROWTYPE;
BEGIN
  UPDATE public.bersa_ai_extracted_documents AS d
  SET training_eligible = true
  WHERE d.document_id = p_document_id
    AND d.extraction_status = 'quarantined'
    AND d.sha256 ~ '^[a-f0-9]{64}$'
    AND d.storage_path IS NOT NULL
    AND d.extracted_characters > 0
    AND d.extraction_pending IS NOT TRUE
  RETURNING d.* INTO v_document;

  IF v_document.document_id IS NULL THEN
    RAISE EXCEPTION 'Document introuvable, texte vide ou extraction encore en attente.';
  END IF;

  RETURN jsonb_build_object(
    'documentId', v_document.document_id,
    'trainingEligible', v_document.training_eligible,
    'extractionStatus', v_document.extraction_status,
    'sha256', v_document.sha256
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_mark_extracted_document_validated(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_mark_extracted_document_validated(uuid)
  TO service_role;
