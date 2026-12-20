-- Replace an original-only OCR placeholder with the recovered extraction in place.
-- Keep the original document ID and original bytes; remove only the transient retry row.
CREATE OR REPLACE FUNCTION public.bersa_merge_recovered_quarantine_document(
  p_pending_document_id uuid,
  p_replacement_document_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pending public.bersa_ai_extracted_documents%ROWTYPE;
  v_replacement public.bersa_ai_extracted_documents%ROWTYPE;
  v_updated public.bersa_ai_extracted_documents%ROWTYPE;
BEGIN
  IF p_pending_document_id IS NULL OR p_replacement_document_id IS NULL
    OR p_pending_document_id = p_replacement_document_id THEN
    RAISE EXCEPTION 'Invalid BERSA OCR recovery document identifiers';
  END IF;

  SELECT * INTO v_pending
  FROM public.bersa_ai_extracted_documents
  WHERE document_id = p_pending_document_id
  FOR UPDATE;

  SELECT * INTO v_replacement
  FROM public.bersa_ai_extracted_documents
  WHERE document_id = p_replacement_document_id
  FOR UPDATE;

  IF v_pending.document_id IS NULL OR v_replacement.document_id IS NULL
    OR v_pending.extraction_status <> 'quarantined'
    OR v_replacement.extraction_status <> 'quarantined'
    OR v_pending.dossier_id IS DISTINCT FROM v_replacement.dossier_id
    OR v_pending.candidate_id IS DISTINCT FROM v_replacement.candidate_id
    OR v_pending.original_storage_path IS NULL
    OR v_pending.original_storage_path IS DISTINCT FROM v_replacement.original_storage_path
    OR v_pending.source_byte_length IS DISTINCT FROM v_replacement.source_byte_length
    OR v_replacement.extracted_characters <= 20
    OR v_replacement.sha256 !~ '^[a-f0-9]{64}$'
    OR v_replacement.storage_path !~ ('^quarantine/' || v_replacement.dossier_id || '/' || v_replacement.candidate_id || '/[a-f0-9]{64}\\.txt$') THEN
    RAISE EXCEPTION 'OCR recovery cannot be linked: document identity, original file or extracted text does not match';
  END IF;

  IF NOT (
    v_pending.extraction_pending IS TRUE
    OR v_pending.extracted_characters <= 20
    OR v_pending.extraction_incomplete IS TRUE
    OR v_pending.ocr_partial IS TRUE
  ) THEN
    RAISE EXCEPTION 'The previous quarantine document is not awaiting OCR recovery';
  END IF;

  -- Delete the temporary retry row first to satisfy the unique
  -- (dossier_id, candidate_id, sha256) constraint. The transaction rolls
  -- back both operations if the original row cannot be updated.
  DELETE FROM public.bersa_ai_extracted_documents
  WHERE document_id = p_replacement_document_id;

  UPDATE public.bersa_ai_extracted_documents
  SET
    requested_url = v_replacement.requested_url,
    final_url = v_replacement.final_url,
    media_type = v_replacement.media_type,
    storage_path = v_replacement.storage_path,
    sha256 = v_replacement.sha256,
    source_byte_length = v_replacement.source_byte_length,
    extracted_characters = v_replacement.extracted_characters,
    retrieved_at = v_replacement.retrieved_at,
    extraction_status = 'quarantined',
    training_eligible = v_replacement.training_eligible,
    extraction_method = v_replacement.extraction_method,
    ocr_pages_scanned = v_replacement.ocr_pages_scanned,
    ocr_partial = v_replacement.ocr_partial,
    extraction_pending = v_replacement.extraction_pending,
    extraction_incomplete = v_replacement.extraction_incomplete,
    acquisition_method = COALESCE(v_replacement.acquisition_method, v_pending.acquisition_method),
    workflow_completed = false,
    workflow_corpus_id = NULL
  WHERE document_id = p_pending_document_id
  RETURNING * INTO v_updated;

  IF v_updated.document_id IS NULL THEN
    RAISE EXCEPTION 'The original BERSA quarantine record could not be updated';
  END IF;

  RETURN jsonb_build_object(
    'documentId', v_updated.document_id,
    'sha256', v_updated.sha256,
    'extractedCharacters', v_updated.extracted_characters,
    'trainingEligible', v_updated.training_eligible,
    'extractionPending', v_updated.extraction_pending,
    'extractionIncomplete', v_updated.extraction_incomplete,
    'merged', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_merge_recovered_quarantine_document(uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_merge_recovered_quarantine_document(uuid,uuid)
  TO service_role;
