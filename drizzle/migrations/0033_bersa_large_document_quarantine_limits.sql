-- Align PostgreSQL quarantine limits with the current bounded ingestion pipeline.
-- Existing rows and their hashes remain unchanged; this only removes stale legacy ceilings.
ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_source_byte_length_check,
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_extracted_characters_check;
ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_source_byte_length_check
    CHECK (source_byte_length BETWEEN 1 AND 50000000),
  ADD CONSTRAINT bersa_ai_extracted_documents_extracted_characters_check
    CHECK (extracted_characters BETWEEN 1 AND 40000000);

-- Preserve original source bytes separately from normalized extracted text.
ALTER TABLE public.bersa_ai_extracted_documents
  ADD COLUMN IF NOT EXISTS original_storage_path text,
  ADD COLUMN IF NOT EXISTS extraction_method text NOT NULL DEFAULT 'native',
  ADD COLUMN IF NOT EXISTS ocr_pages_scanned integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ocr_partial boolean NOT NULL DEFAULT false;

ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_media_type_check;
ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_media_type_check
  CHECK (media_type IN ('text/html','application/xhtml+xml','application/xml','text/xml','application/pdf','text/plain','image/png','image/jpeg'));

ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_original_path_check;
ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_original_path_check
  CHECK (original_storage_path IS NULL OR original_storage_path ~
    '^original/[a-z0-9-]+/[a-f0-9]{64}/[a-f0-9]{64}\.bin$');
ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_extraction_method_check;
ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_extraction_method_check
  CHECK (extraction_method IN ('native','ocr'));
ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_ocr_pages_check;
ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_ocr_pages_check
  CHECK (ocr_pages_scanned BETWEEN 0 AND 30000);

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
    OR p_media_type NOT IN ('text/html','application/xhtml+xml','application/xml','text/xml','application/pdf','text/plain','image/png','image/jpeg')
    OR p_storage_path !~ ('^quarantine/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}\.txt$')
    OR p_original_storage_path !~ ('^original/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}\.bin$')
    OR p_sha256 !~ '^[a-f0-9]{64}$'
    OR p_source_byte_length NOT BETWEEN 1 AND 50000000
    OR p_extracted_characters NOT BETWEEN 1 AND 40000000
    OR p_retrieved_at IS NULL
    OR p_extraction_method NOT IN ('native','ocr')
    OR p_ocr_pages_scanned NOT BETWEEN 0 AND 30000
    OR (p_extraction_method = 'native' AND (p_ocr_pages_scanned <> 0 OR p_ocr_partial))
    OR (p_extraction_method = 'ocr' AND p_ocr_pages_scanned < 1) THEN
    RAISE EXCEPTION 'Invalid BERSA extracted-document metadata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bersa_ai_source_candidates c WHERE c.dossier_id=p_dossier_id AND c.candidate_id=p_candidate_id) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;
  INSERT INTO public.bersa_ai_extracted_documents (
    dossier_id,candidate_id,requested_url,final_url,media_type,storage_path,original_storage_path,
    sha256,source_byte_length,extracted_characters,retrieved_at,extraction_status,training_eligible,
    extraction_method,ocr_pages_scanned,ocr_partial
  ) VALUES (p_dossier_id,p_candidate_id,p_requested_url,p_final_url,p_media_type,p_storage_path,
    p_original_storage_path,p_sha256,p_source_byte_length,p_extracted_characters,p_retrieved_at,
    'quarantined',false,p_extraction_method,p_ocr_pages_scanned,p_ocr_partial)
  ON CONFLICT (dossier_id,candidate_id,sha256) DO NOTHING;
  SELECT * INTO v_document FROM public.bersa_ai_extracted_documents
    WHERE dossier_id=p_dossier_id AND candidate_id=p_candidate_id AND sha256=p_sha256;
  IF v_document.document_id IS NULL OR v_document.training_eligible IS DISTINCT FROM false
    OR v_document.original_storage_path IS DISTINCT FROM p_original_storage_path THEN
    RAISE EXCEPTION 'BERSA extracted-document persistence integrity failure';
  END IF;
  RETURN jsonb_build_object('documentId',v_document.document_id,'dossierId',v_document.dossier_id,
    'candidateId',v_document.candidate_id,'sha256',v_document.sha256,
    'storageBucket',v_document.storage_bucket,'storagePath',v_document.storage_path,
    'originalStoragePath',v_document.original_storage_path,'extractionMethod',v_document.extraction_method,
    'ocrPagesScanned',v_document.ocr_pages_scanned,'ocrPartial',v_document.ocr_partial,
    'extractionStatus',v_document.extraction_status,'trainingEligible',false);
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_list_extracted_documents(
  p_dossier_id text, p_limit integer DEFAULT 50
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','technology','economy-development','health','environment')
    OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid BERSA quarantine listing request';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT document_id,dossier_id,candidate_id,requested_url,final_url,media_type,sha256,
        source_byte_length,extracted_characters,extraction_status,training_eligible,retrieved_at,created_at,
        original_storage_path,extraction_method,ocr_pages_scanned,ocr_partial
      FROM public.bersa_ai_extracted_documents WHERE dossier_id=p_dossier_id
      ORDER BY created_at DESC LIMIT p_limit
    ) d;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_extracted_document(p_document_id uuid)
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'documentId',document_id,'dossierId',dossier_id,'candidateId',candidate_id,
    'requestedUrl',requested_url,'finalUrl',final_url,'mediaType',media_type,
    'storageBucket',storage_bucket,'storagePath',storage_path,'originalStoragePath',original_storage_path,
    'sha256',sha256,'sourceByteLength',source_byte_length,'extractedCharacters',extracted_characters,
    'extractionStatus',extraction_status,'extractionMethod',extraction_method,
    'ocrPagesScanned',ocr_pages_scanned,'ocrPartial',ocr_partial,
    'trainingEligible',training_eligible,'retrievedAt',retrieved_at,'createdAt',created_at
  ) FROM public.bersa_ai_extracted_documents WHERE document_id=p_document_id;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamptz,text,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamptz,text,integer,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.bersa_list_extracted_documents(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_extracted_document(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_list_extracted_documents(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_extracted_document(uuid) TO service_role;
