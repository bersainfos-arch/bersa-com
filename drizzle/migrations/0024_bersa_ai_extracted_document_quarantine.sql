-- BERSA-LM extracted-document quarantine registry.
-- Full text stays in the private Supabase Storage bucket; PostgreSQL stores metadata only.
-- No extraction or rights review can grant training eligibility.

CREATE TABLE IF NOT EXISTS public.bersa_ai_extracted_documents (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id text NOT NULL,
  candidate_id text NOT NULL,
  requested_url text NOT NULL CHECK (requested_url ~ '^https?://' AND length(requested_url) <= 2048),
  final_url text NOT NULL CHECK (final_url ~ '^https?://' AND length(final_url) <= 2048),
  media_type text NOT NULL CHECK (media_type IN ('text/html', 'application/xhtml+xml', 'application/xml', 'text/xml', 'application/pdf', 'text/plain')),
  storage_bucket text NOT NULL DEFAULT 'bersa-lm-storage' CHECK (storage_bucket = 'bersa-lm-storage'),
  storage_path text NOT NULL CHECK (storage_path ~ '^quarantine/[a-z0-9-]+/[a-f0-9]{64}/[a-f0-9]{64}\.txt$'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  source_byte_length bigint NOT NULL CHECK (source_byte_length BETWEEN 1 AND 50000000),
  extracted_characters integer NOT NULL CHECK (extracted_characters BETWEEN 1 AND 10000000),
  extraction_status text NOT NULL DEFAULT 'quarantined' CHECK (extraction_status IN ('quarantined', 'review_pending', 'rejected', 'unavailable')),
  training_eligible boolean NOT NULL DEFAULT false CHECK (training_eligible = false),
  retrieved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (dossier_id, candidate_id) REFERENCES public.bersa_ai_source_candidates(dossier_id, candidate_id),
  UNIQUE (dossier_id, candidate_id, sha256),
  UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS bersa_ai_extracted_documents_review_idx
  ON public.bersa_ai_extracted_documents (dossier_id, extraction_status, created_at DESC);
CREATE INDEX IF NOT EXISTS bersa_ai_extracted_documents_candidate_idx
  ON public.bersa_ai_extracted_documents (dossier_id, candidate_id, created_at DESC);

ALTER TABLE public.bersa_ai_extracted_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bersa_ai_extracted_documents FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bersa_record_extracted_document(
  p_dossier_id text, p_candidate_id text, p_requested_url text, p_final_url text,
  p_media_type text, p_storage_path text, p_sha256 text,
  p_source_byte_length bigint, p_extracted_characters integer, p_retrieved_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_document public.bersa_ai_extracted_documents%ROWTYPE;
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_candidate_id !~ '^[a-f0-9]{64}$'
    OR p_requested_url !~ '^https://' OR length(p_requested_url) > 2048
    OR p_final_url !~ '^https://' OR length(p_final_url) > 2048
    OR p_media_type NOT IN ('text/html','application/xhtml+xml','application/xml','text/xml','application/pdf','text/plain')
    OR p_storage_path !~ ('^quarantine/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}\.txt$')
    OR p_sha256 !~ '^[a-f0-9]{64}$'
    OR p_source_byte_length NOT BETWEEN 1 AND 50000000
    OR p_extracted_characters NOT BETWEEN 1 AND 10000000
    OR p_retrieved_at IS NULL THEN
    RAISE EXCEPTION 'Invalid BERSA extracted-document metadata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bersa_ai_source_candidates c WHERE c.dossier_id=p_dossier_id AND c.candidate_id=p_candidate_id) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;
  INSERT INTO public.bersa_ai_extracted_documents (
    dossier_id,candidate_id,requested_url,final_url,media_type,storage_path,sha256,
    source_byte_length,extracted_characters,retrieved_at,extraction_status,training_eligible
  ) VALUES (p_dossier_id,p_candidate_id,p_requested_url,p_final_url,p_media_type,p_storage_path,p_sha256,
    p_source_byte_length,p_extracted_characters,p_retrieved_at,'quarantined',false)
  ON CONFLICT (dossier_id,candidate_id,sha256) DO NOTHING;
  SELECT * INTO v_document FROM public.bersa_ai_extracted_documents
    WHERE dossier_id=p_dossier_id AND candidate_id=p_candidate_id AND sha256=p_sha256;
  IF v_document.document_id IS NULL OR v_document.training_eligible IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'BERSA extracted-document persistence integrity failure';
  END IF;
  RETURN jsonb_build_object('documentId',v_document.document_id,'dossierId',v_document.dossier_id,
    'candidateId',v_document.candidate_id,'sha256',v_document.sha256,
    'storageBucket',v_document.storage_bucket,'storagePath',v_document.storage_path,
    'extractionStatus',v_document.extraction_status,'trainingEligible',false);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_extracted_document(text,text,text,text,text,text,text,bigint,integer,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_extracted_document(text,text,text,text,text,text,text,bigint,integer,timestamptz) TO service_role;
