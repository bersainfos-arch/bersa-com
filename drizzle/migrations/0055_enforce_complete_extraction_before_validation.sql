-- Enforce extraction completeness at the database boundary as well as the
-- API boundary. No service call can mark partial OCR as trainable.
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
    AND d.ocr_partial IS NOT TRUE
    AND d.extraction_incomplete IS NOT TRUE
  RETURNING d.* INTO v_document;

  IF v_document.document_id IS NULL THEN
    RAISE EXCEPTION 'Document introuvable, texte vide ou extraction incomplète/en attente.';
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
