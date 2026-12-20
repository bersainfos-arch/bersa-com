-- BERSA-LM: permanently remove licence/proof/rights-review conditions
-- from technical document validation and training eligibility.
-- SHA-256, original-file integrity, extraction completeness and access-challenge
-- checks remain technical safeguards; no legal review or human decision is called.

DROP TRIGGER IF EXISTS bersa_revoke_document_training_on_rights_change
  ON public.bersa_ai_source_rights_reviews;
DROP FUNCTION IF EXISTS public.bersa_revoke_document_training_on_rights_change();

CREATE OR REPLACE FUNCTION public.bersa_mark_extracted_document_validated(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_document public.bersa_ai_extracted_documents%ROWTYPE;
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
  RETURNING d.* INTO v_document;

  IF v_document.document_id IS NULL THEN
    RAISE EXCEPTION 'Document non prêt : intégrité, original conservé et extraction complète obligatoires.';
  END IF;

  RETURN jsonb_build_object(
    'documentId', v_document.document_id,
    'trainingEligible', v_document.training_eligible,
    'extractionStatus', v_document.extraction_status,
    'sha256', v_document.sha256
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_mark_extracted_document_validated(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_mark_extracted_document_validated(uuid)
  TO service_role;

-- Les anciens dossiers ne sont pas supprimés. Leur admissibilité technique
-- est recalculée lorsqu'ils sont revérifiés depuis le parcours BERSA-LM.
