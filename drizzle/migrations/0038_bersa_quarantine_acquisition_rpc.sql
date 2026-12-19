-- Restrict acquisition-method writes to the trusted server RPC.
CREATE OR REPLACE FUNCTION public.bersa_set_extracted_document_acquisition_method(
  p_document_id uuid,
  p_acquisition_method text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_acquisition_method NOT IN (
    'automatic_download','manual_file_upload','manual_text',
    'automatic_page_capture','unknown'
  ) THEN
    RAISE EXCEPTION 'Invalid BERSA acquisition method';
  END IF;
  UPDATE public.bersa_ai_extracted_documents
    SET acquisition_method = p_acquisition_method
    WHERE document_id = p_document_id;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_set_extracted_document_acquisition_method(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_set_extracted_document_acquisition_method(uuid,text) TO service_role;
