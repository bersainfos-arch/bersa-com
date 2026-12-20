-- Permit the trusted server role to mark only the workflow completion flag.
-- Do not grant general table UPDATE/INSERT/DELETE access: document writes remain
-- restricted to the SECURITY DEFINER ingestion RPCs and RLS remains enabled.
GRANT UPDATE (workflow_completed)
  ON TABLE public.bersa_ai_extracted_documents
  TO service_role;
