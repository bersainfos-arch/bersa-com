-- Keep incomplete captures out of BERSA-LM training without reintroducing
-- licence evidence or human legal-review requirements.
UPDATE public.bersa_ai_extracted_documents
SET training_eligible = false
WHERE training_eligible = true
  AND (extracted_characters < 200 OR ocr_partial IS TRUE);

CREATE OR REPLACE FUNCTION public.bersa_mark_extracted_document_validated(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_document public.bersa_ai_extracted_documents%ROWTYPE;
BEGIN
  UPDATE public.bersa_ai_extracted_documents
    SET training_eligible = true
    WHERE document_id = p_document_id
      AND extraction_status = 'quarantined'
      AND sha256 ~ '^[a-f0-9]{64}$'
      AND extracted_characters >= 200
      AND ocr_partial IS NOT TRUE
      AND original_storage_path IS NOT NULL
    RETURNING * INTO v_document;
  IF v_document.document_id IS NULL THEN
    SELECT * INTO v_document FROM public.bersa_ai_extracted_documents WHERE document_id=p_document_id;
    IF v_document.document_id IS NULL OR v_document.training_eligible IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Document non prêt pour validation technique BERSA-LM';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'documentId',v_document.document_id,
    'trainingEligible',v_document.training_eligible,
    'extractionStatus',v_document.extraction_status,
    'sha256',v_document.sha256
  );
END;
$$;
REVOKE ALL ON FUNCTION public.bersa_mark_extracted_document_validated(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_mark_extracted_document_validated(uuid) TO service_role;
