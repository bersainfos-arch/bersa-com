-- Complete the narrowly scoped permissions used by the authenticated BERSA
-- operator deletion endpoint. The service-role key remains server-only.
-- No SELECT grant is added for document contents or user profile data.
GRANT SELECT (storage_path, original_storage_path, candidate_id, sha256)
  ON TABLE public.bersa_ai_extracted_documents
  TO service_role;

GRANT DELETE
  ON TABLE public.bersa_ai_extracted_documents
  TO service_role;
