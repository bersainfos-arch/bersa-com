-- Restore the complete BERSA quarantine dossier allowlist.
-- history-culture was missing from migration 0026 although the client loads it
-- together with every other dossier; Promise.all therefore rejected the list.
CREATE OR REPLACE FUNCTION public.bersa_list_extracted_documents(
  p_dossier_id text, p_limit integer DEFAULT 50
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_dossier_id NOT IN (
    'general','education','science','mathematics','law-governance',
    'history-culture','technology','economy-development','health','environment'
  ) OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid BERSA quarantine listing request';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT document_id,dossier_id,candidate_id,requested_url,final_url,media_type,sha256,
        source_byte_length,extracted_characters,extraction_status,training_eligible,retrieved_at,created_at,
        original_storage_path,extraction_method,ocr_pages_scanned,ocr_partial
      FROM public.bersa_ai_extracted_documents
      WHERE dossier_id=p_dossier_id
      ORDER BY created_at DESC
      LIMIT p_limit
    ) d;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_list_extracted_documents(text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_list_extracted_documents(text,integer) TO service_role;
