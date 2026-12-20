-- Re-ingesting the same source fingerprint must reset stale admission flags.
-- Otherwise an old validated/completed row could remain hidden or trainable
-- after its original file or extracted text has been refreshed.
-- Expand the supported source formats while preserving strict MIME validation.
ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_media_type_check;

ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_media_type_check
  CHECK (media_type = ANY (ARRAY[
    'text/html','application/xhtml+xml','application/xml','text/xml','application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet',
    'application/vnd.oasis.opendocument.presentation','application/epub+zip',
    'application/rtf','text/rtf',
    'text/plain','text/csv','text/markdown','text/tab-separated-values','application/json',
    'image/png','image/jpeg','image/webp','image/gif','image/bmp','image/tiff','image/svg+xml'
  ]::text[]));

-- Make repeated ingestion idempotent when extracted text is unchanged but
-- the source HTML/PDF bytes (and therefore original SHA-256 path) have changed.
CREATE OR REPLACE FUNCTION public.bersa_record_extracted_document_v2(
  p_dossier_id text, p_candidate_id text, p_requested_url text, p_final_url text,
  p_media_type text, p_storage_path text, p_original_storage_path text, p_sha256 text,
  p_source_byte_length bigint, p_extracted_characters integer, p_retrieved_at timestamptz,
  p_extraction_method text, p_ocr_pages_scanned integer, p_ocr_partial boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_document public.bersa_ai_extracted_documents%ROWTYPE;
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_candidate_id !~ '^[a-f0-9]{64}$'
    OR p_requested_url !~ '^https://' OR length(p_requested_url) > 2048
    OR p_final_url !~ '^https://' OR length(p_final_url) > 2048
    OR p_media_type NOT IN (
      'text/html','application/xhtml+xml','application/xml','text/xml','application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet',
      'application/vnd.oasis.opendocument.presentation','application/epub+zip',
      'application/rtf','text/rtf',
      'text/plain','text/csv','text/markdown','text/tab-separated-values','application/json',
      'image/png','image/jpeg','image/webp','image/gif','image/bmp','image/tiff','image/svg+xml'
    )
    OR p_storage_path !~ ('^quarantine/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}\.txt$')
    OR p_original_storage_path !~ ('^original/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}\.bin$')
    OR p_sha256 !~ '^[a-f0-9]{64}$'
    OR p_source_byte_length NOT BETWEEN 1 AND 50000000
    OR p_extracted_characters NOT BETWEEN 1 AND 2147483647
    OR p_retrieved_at IS NULL
    OR p_extraction_method NOT IN ('native','ocr')
    OR p_ocr_pages_scanned NOT BETWEEN 0 AND 30000
    OR (p_extraction_method = 'native' AND (p_ocr_pages_scanned <> 0 OR p_ocr_partial))
    OR (p_extraction_method = 'ocr' AND p_ocr_pages_scanned < 1) THEN
    RAISE EXCEPTION 'Invalid BERSA extracted-document metadata';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.bersa_ai_source_candidates c
    WHERE c.dossier_id=p_dossier_id AND c.candidate_id=p_candidate_id
  ) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;

  INSERT INTO public.bersa_ai_extracted_documents (
    dossier_id,candidate_id,requested_url,final_url,media_type,storage_path,original_storage_path,
    sha256,source_byte_length,extracted_characters,retrieved_at,extraction_status,training_eligible,
    extraction_method,ocr_pages_scanned,ocr_partial
  ) VALUES (
    p_dossier_id,p_candidate_id,p_requested_url,p_final_url,p_media_type,p_storage_path,
    p_original_storage_path,p_sha256,p_source_byte_length,p_extracted_characters,p_retrieved_at,
    'quarantined',false,p_extraction_method,p_ocr_pages_scanned,p_ocr_partial
  )
  ON CONFLICT (dossier_id,candidate_id,sha256) DO UPDATE SET
    requested_url = EXCLUDED.requested_url,
    final_url = EXCLUDED.final_url,
    media_type = EXCLUDED.media_type,
    storage_path = EXCLUDED.storage_path,
    original_storage_path = EXCLUDED.original_storage_path,
    source_byte_length = EXCLUDED.source_byte_length,
    extracted_characters = EXCLUDED.extracted_characters,
    retrieved_at = EXCLUDED.retrieved_at,
    extraction_status = 'quarantined',
    training_eligible = false,
    extraction_method = EXCLUDED.extraction_method,
    ocr_pages_scanned = EXCLUDED.ocr_pages_scanned,
    ocr_partial = EXCLUDED.ocr_partial,
    extraction_pending = NULL,
    extraction_incomplete = false,
    workflow_completed = false,
    workflow_corpus_id = NULL;

  SELECT * INTO v_document
  FROM public.bersa_ai_extracted_documents
  WHERE dossier_id=p_dossier_id AND candidate_id=p_candidate_id AND sha256=p_sha256;

  IF v_document.document_id IS NULL
    OR v_document.training_eligible IS NULL
    OR v_document.storage_path IS DISTINCT FROM p_storage_path
    OR v_document.original_storage_path IS DISTINCT FROM p_original_storage_path
    OR v_document.source_byte_length IS DISTINCT FROM p_source_byte_length THEN
    RAISE EXCEPTION 'BERSA extracted-document persistence integrity failure';
  END IF;

  RETURN jsonb_build_object(
    'documentId',v_document.document_id,'dossierId',v_document.dossier_id,
    'candidateId',v_document.candidate_id,'sha256',v_document.sha256,
    'storageBucket',v_document.storage_bucket,'storagePath',v_document.storage_path,
    'originalStoragePath',v_document.original_storage_path,'extractionMethod',v_document.extraction_method,
    'ocrPagesScanned',v_document.ocr_pages_scanned,'ocrPartial',v_document.ocr_partial,
    'extractionStatus',v_document.extraction_status,'trainingEligible',v_document.training_eligible
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamptz,text,integer,boolean)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamptz,text,integer,boolean)
  TO service_role;
