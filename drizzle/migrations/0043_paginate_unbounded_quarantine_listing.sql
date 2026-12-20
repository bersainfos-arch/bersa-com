-- Paginate the quarantine listing so the operator can handle arbitrarily
-- many documents without loading an unbounded response in one request.
DROP FUNCTION IF EXISTS public.bersa_list_extracted_documents(text, integer);

CREATE OR REPLACE FUNCTION public.bersa_list_extracted_documents(
  p_dossier_id text,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_limit NOT BETWEEN 1 AND 100
    OR p_offset < 0 THEN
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
      ORDER BY created_at DESC, document_id DESC
      LIMIT p_limit OFFSET p_offset
    ) d;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_list_extracted_documents(text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_list_extracted_documents(text, integer, integer)
  TO service_role;
