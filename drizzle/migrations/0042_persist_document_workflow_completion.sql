-- Persist the end of the document workflow after a successful durable corpus import.
ALTER TABLE public.bersa_ai_extracted_documents
  ADD COLUMN IF NOT EXISTS workflow_completed boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_bersa_ai_extracted_documents_pending_workflow
  ON public.bersa_ai_extracted_documents (dossier_id, created_at DESC)
  WHERE workflow_completed IS NOT TRUE;

CREATE OR REPLACE FUNCTION public.bersa_list_extracted_documents(p_dossier_id text, p_limit integer DEFAULT 50)
RETURNS jsonb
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
      WHERE dossier_id=p_dossier_id AND workflow_completed IS NOT TRUE
      ORDER BY created_at DESC LIMIT p_limit
    ) d;
  RETURN v_result;
END;
$$;
