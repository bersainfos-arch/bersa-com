-- Permit the trusted server role to mark only the workflow completion flag.
-- The two read columns are limited to the UPDATE filters; do not grant broad
-- table SELECT/UPDATE/INSERT/DELETE access. RLS remains enabled and document
-- writes stay restricted to the SECURITY DEFINER ingestion RPCs.
GRANT SELECT (document_id, extraction_status)
  ON TABLE public.bersa_ai_extracted_documents
  TO service_role;

GRANT UPDATE (workflow_completed)
  ON TABLE public.bersa_ai_extracted_documents
  TO service_role;
