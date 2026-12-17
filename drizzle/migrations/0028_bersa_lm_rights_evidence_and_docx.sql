-- BERSA-LM: persist automatic rights inspections and accept native DOCX quarantine.
ALTER TABLE public.bersa_ai_extracted_documents
  DROP CONSTRAINT IF EXISTS bersa_ai_extracted_documents_media_type_check;
ALTER TABLE public.bersa_ai_extracted_documents
  ADD CONSTRAINT bersa_ai_extracted_documents_media_type_check
  CHECK (media_type IN ('text/html','application/xhtml+xml','application/xml','text/xml','application/pdf','text/plain','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document'));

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
    OR p_media_type NOT IN ('text/html','application/xhtml+xml','application/xml','text/xml','application/pdf','text/plain','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    OR p_storage_path !~ ('^quarantine/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}[.]txt$')
    OR p_original_storage_path !~ ('^original/' || p_dossier_id || '/' || p_candidate_id || '/[a-f0-9]{64}[.]bin$')
    OR p_sha256 !~ '^[a-f0-9]{64}$'
    OR p_source_byte_length NOT BETWEEN 1 AND 10485760
    OR p_extracted_characters NOT BETWEEN 1 AND 500000
    OR p_retrieved_at IS NULL OR p_extraction_method NOT IN ('native','ocr')
    OR p_ocr_pages_scanned NOT BETWEEN 0 AND 500
    OR (p_extraction_method = 'native' AND (p_ocr_pages_scanned <> 0 OR p_ocr_partial))
    OR (p_extraction_method = 'ocr' AND p_ocr_pages_scanned < 1) THEN
    RAISE EXCEPTION 'Invalid BERSA extracted-document metadata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bersa_ai_source_candidates WHERE dossier_id=p_dossier_id AND candidate_id=p_candidate_id) THEN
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

CREATE TABLE IF NOT EXISTS public.bersa_ai_source_rights_evidence (
  evidence_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id text NOT NULL,
  candidate_id text NOT NULL,
  inspected_url text NOT NULL CHECK (inspected_url ~ '^https://' AND length(inspected_url) <= 2048),
  inspection_status text NOT NULL CHECK (inspection_status IN ('license-detected','license-not-detected','rights-evidence-detected','manual-review-required','inspection-error','already-approved')),
  detected_content_type text NOT NULL DEFAULT '' CHECK (length(detected_content_type) <= 160),
  license_label text NOT NULL DEFAULT '' CHECK (length(license_label) <= 300),
  license_url text NOT NULL DEFAULT '' CHECK (length(license_url) <= 2048),
  license_link_declared boolean NOT NULL DEFAULT false,
  evidence_description text NOT NULL DEFAULT '' CHECK (length(evidence_description) <= 4000),
  rights_evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(rights_evidence) = 'array'),
  metadata_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata_snapshot) = 'object'),
  inspected_at timestamptz NOT NULL DEFAULT now(),
  training_eligible boolean NOT NULL DEFAULT false CHECK (training_eligible = false),
  FOREIGN KEY (dossier_id,candidate_id) REFERENCES public.bersa_ai_source_candidates(dossier_id,candidate_id)
);
CREATE INDEX IF NOT EXISTS bersa_ai_source_rights_evidence_candidate_idx
  ON public.bersa_ai_source_rights_evidence(dossier_id,candidate_id,inspected_at DESC);
ALTER TABLE public.bersa_ai_source_rights_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bersa_ai_source_rights_evidence FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.bersa_record_source_rights_evidence(
  p_dossier_id text,p_candidate_id text,p_inspected_url text,p_inspection_status text,
  p_detected_content_type text,p_license_label text,p_license_url text,
  p_license_link_declared boolean,p_evidence_description text,
  p_rights_evidence jsonb,p_metadata_snapshot jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_id uuid;
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_candidate_id !~ '^[a-f0-9]{64}$' OR p_inspected_url !~ '^https://' OR length(p_inspected_url)>2048
    OR p_inspection_status NOT IN ('license-detected','license-not-detected','rights-evidence-detected','manual-review-required','inspection-error','already-approved')
    OR length(coalesce(p_detected_content_type,''))>160 OR length(coalesce(p_license_label,''))>300
    OR length(coalesce(p_license_url,''))>2048 OR length(coalesce(p_evidence_description,''))>4000
    OR jsonb_typeof(p_rights_evidence) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rights_evidence)>200
    OR jsonb_typeof(p_metadata_snapshot) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid BERSA automatic rights evidence payload';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bersa_ai_source_candidates WHERE dossier_id=p_dossier_id AND candidate_id=p_candidate_id) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;
  INSERT INTO public.bersa_ai_source_rights_evidence (
    dossier_id,candidate_id,inspected_url,inspection_status,detected_content_type,
    license_label,license_url,license_link_declared,evidence_description,rights_evidence,metadata_snapshot
  ) VALUES (p_dossier_id,p_candidate_id,p_inspected_url,p_inspection_status,
    coalesce(p_detected_content_type,''),coalesce(p_license_label,''),coalesce(p_license_url,''),
    coalesce(p_license_link_declared,false),left(coalesce(p_evidence_description,''),4000),
    p_rights_evidence,p_metadata_snapshot) RETURNING evidence_id INTO v_id;
  RETURN jsonb_build_object('evidenceId',v_id,'inspectionStatus',p_inspection_status,'trainingEligible',false);
END;
$$;
REVOKE ALL ON FUNCTION public.bersa_record_source_rights_evidence(text,text,text,text,text,text,text,boolean,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_source_rights_evidence(text,text,text,text,text,text,text,boolean,text,jsonb,jsonb) TO service_role;
