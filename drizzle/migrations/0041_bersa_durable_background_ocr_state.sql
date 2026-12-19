-- Durable background OCR state. NULL means legacy/unscheduled; true means queued;
-- false means the pending attempt finished and must not be auto-enqueued again.
ALTER TABLE public.bersa_ai_extracted_documents
  ADD COLUMN IF NOT EXISTS extraction_pending boolean;

CREATE OR REPLACE FUNCTION public.bersa_set_extracted_document_extraction_pending(
  p_document_id uuid,
  p_pending boolean
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.bersa_ai_extracted_documents
  SET extraction_pending = p_pending
  WHERE document_id = p_document_id
    AND extraction_status = 'quarantined';
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_list_extracted_documents(
  p_dossier_id text, p_limit integer DEFAULT 50
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid BERSA quarantine listing request';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT document_id,dossier_id,candidate_id,requested_url,final_url,media_type,sha256,
        source_byte_length,extracted_characters,extraction_status,training_eligible,retrieved_at,created_at,
        original_storage_path,extraction_method,ocr_pages_scanned,ocr_partial,extraction_pending,acquisition_method
      FROM public.bersa_ai_extracted_documents
      WHERE dossier_id=p_dossier_id
      ORDER BY created_at DESC LIMIT p_limit
    ) d;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_extracted_document(p_document_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'documentId',document_id,'dossierId',dossier_id,'candidateId',candidate_id,
    'requestedUrl',requested_url,'finalUrl',final_url,'mediaType',media_type,
    'storageBucket',storage_bucket,'storagePath',storage_path,'originalStoragePath',original_storage_path,
    'sha256',sha256,'sourceByteLength',source_byte_length,'extractedCharacters',extracted_characters,
    'extractionStatus',extraction_status,'extractionMethod',extraction_method,
    'ocrPagesScanned',ocr_pages_scanned,'ocrPartial',ocr_partial,'extractionPending',extraction_pending,
    'trainingEligible',training_eligible,'retrievedAt',retrieved_at,'createdAt',created_at
  )
  FROM public.bersa_ai_extracted_documents
  WHERE document_id=p_document_id;
$$;

REVOKE ALL ON FUNCTION public.bersa_set_extracted_document_extraction_pending(uuid,boolean)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_set_extracted_document_extraction_pending(uuid,boolean)
  TO service_role;
REVOKE ALL ON FUNCTION public.bersa_list_extracted_documents(text,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_list_extracted_documents(text,integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.bersa_get_extracted_document(uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_get_extracted_document(uuid)
  TO service_role;
