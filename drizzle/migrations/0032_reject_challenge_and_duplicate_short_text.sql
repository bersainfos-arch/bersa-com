-- Do not let repeated short extraction boilerplate become multiple training records.
WITH duplicate_short_text AS (
  SELECT sha256
  FROM public.bersa_ai_extracted_documents
  WHERE extracted_characters <= 500
  GROUP BY sha256
  HAVING count(*) > 1
)
UPDATE public.bersa_ai_extracted_documents AS d
SET training_eligible = false
WHERE d.training_eligible = true
  AND (
    (d.extracted_characters <= 500 AND EXISTS (
      SELECT 1 FROM duplicate_short_text x WHERE x.sha256 = d.sha256
    ))
    OR coalesce(d.final_url, '') ILIKE '%verify_human%'
    OR coalesce(d.final_url, '') ILIKE '%captcha%'
    OR coalesce(d.final_url, '') ILIKE '%challenge%'
  );

CREATE OR REPLACE FUNCTION public.bersa_mark_extracted_document_validated(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_document public.bersa_ai_extracted_documents%ROWTYPE;
BEGIN
  UPDATE public.bersa_ai_extracted_documents AS d
    SET training_eligible = true
    WHERE d.document_id = p_document_id
      AND d.extraction_status = 'quarantined'
      AND d.sha256 ~ '^[a-f0-9]{64}$'
      AND d.extracted_characters >= 200
      AND d.ocr_partial IS NOT TRUE
      AND d.original_storage_path IS NOT NULL
      AND coalesce(d.final_url, '') !~* '(verify[_-]?human|captcha|challenge|access[-_]?denied|/login)'
      AND NOT EXISTS (
        SELECT 1
        FROM public.bersa_ai_extracted_documents AS other
        WHERE other.document_id <> d.document_id
          AND other.sha256 = d.sha256
          AND other.extracted_characters <= 500
          AND d.extracted_characters <= 500
      )
    RETURNING d.* INTO v_document;
  IF v_document.document_id IS NULL THEN
    SELECT * INTO v_document FROM public.bersa_ai_extracted_documents WHERE document_id=p_document_id;
    IF v_document.document_id IS NULL OR v_document.training_eligible IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Document non prêt : extraction incomplète, page de protection ou contenu court dupliqué';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'documentId',v_document.document_id,
    'trainingEligible',v_document.training_eligible,
    'extractionStatus',v_document.extraction_status,
    'sha256',v_document.sha256
  );
END;
$$;
REVOKE ALL ON FUNCTION public.bersa_mark_extracted_document_validated(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_mark_extracted_document_validated(uuid) TO service_role;