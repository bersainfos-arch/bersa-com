-- BERSA-LM: technical integrity alone never grants training permission.
-- Revoke legacy technical-only flags and enforce a current human-approved rights review.
UPDATE public.bersa_ai_extracted_documents AS d
SET training_eligible = false
WHERE d.training_eligible = true
  AND (
    d.extracted_characters < 200
    OR d.ocr_partial IS TRUE
    OR d.original_storage_path IS NULL
    OR coalesce(d.final_url, '') ~* '(verify[_-]?human|captcha|challenge|access[-_]?denied|/login)'
    OR (
      d.extracted_characters <= 500
      AND EXISTS (
        SELECT 1
        FROM public.bersa_ai_extracted_documents AS other
        WHERE other.document_id <> d.document_id
          AND other.sha256 = d.sha256
          AND other.extracted_characters <= 500
      )
    )
    OR NOT EXISTS (
      SELECT 1
      FROM public.bersa_ai_source_rights_reviews AS r
      WHERE r.dossier_id = d.dossier_id
        AND r.candidate_id = d.candidate_id
        AND r.decision = 'approved'
        AND r.reviewer_id NOT LIKE 'BERSA-LM-AUTO-RIGHTS-POLICY-%'
        AND r.authorization IN ('public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'explicit-permission')
        AND r.commercial_use_confirmed IS TRUE
        AND r.derivative_use_confirmed IS TRUE
        AND length(trim(r.evidence_description)) >= 10
        AND r.evidence_url ~ '^https?://'
        AND r.event_sequence = (
          SELECT max(latest.event_sequence)
          FROM public.bersa_ai_source_rights_reviews AS latest
          WHERE latest.dossier_id = r.dossier_id
            AND latest.candidate_id = r.candidate_id
        )
    )
  );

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
    AND NOT (
      d.extracted_characters <= 500
      AND EXISTS (
        SELECT 1
        FROM public.bersa_ai_extracted_documents AS other
        WHERE other.document_id <> d.document_id
          AND other.sha256 = d.sha256
          AND other.extracted_characters <= 500
      )
    )
    AND EXISTS (
      SELECT 1
      FROM public.bersa_ai_source_rights_reviews AS r
      WHERE r.dossier_id = d.dossier_id
        AND r.candidate_id = d.candidate_id
        AND r.decision = 'approved'
        AND r.reviewer_id NOT LIKE 'BERSA-LM-AUTO-RIGHTS-POLICY-%'
        AND r.authorization IN ('public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'explicit-permission')
        AND r.commercial_use_confirmed IS TRUE
        AND r.derivative_use_confirmed IS TRUE
        AND length(trim(r.evidence_description)) >= 10
        AND r.evidence_url ~ '^https?://'
        AND r.event_sequence = (
          SELECT max(latest.event_sequence)
          FROM public.bersa_ai_source_rights_reviews AS latest
          WHERE latest.dossier_id = r.dossier_id
            AND latest.candidate_id = r.candidate_id
        )
    )
  RETURNING d.* INTO v_document;

  IF v_document.document_id IS NULL THEN
    RAISE EXCEPTION 'Document non prêt : intégrité, extraction complète et autorisation humaine actuelle sont obligatoires.';
  END IF;

  RETURN jsonb_build_object(
    'documentId', v_document.document_id,
    'trainingEligible', v_document.training_eligible,
    'extractionStatus', v_document.extraction_status,
    'sha256', v_document.sha256
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_revoke_document_training_on_rights_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.decision <> 'approved'
    OR NEW.reviewer_id LIKE 'BERSA-LM-AUTO-RIGHTS-POLICY-%' THEN
    UPDATE public.bersa_ai_extracted_documents
    SET training_eligible = false
    WHERE dossier_id = NEW.dossier_id
      AND candidate_id = NEW.candidate_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS bersa_revoke_document_training_on_rights_change
  ON public.bersa_ai_source_rights_reviews;
CREATE TRIGGER bersa_revoke_document_training_on_rights_change
AFTER INSERT ON public.bersa_ai_source_rights_reviews
FOR EACH ROW
EXECUTE FUNCTION public.bersa_revoke_document_training_on_rights_change();

REVOKE ALL ON FUNCTION public.bersa_mark_extracted_document_validated(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_mark_extracted_document_validated(uuid)
  TO service_role;
REVOKE ALL ON FUNCTION public.bersa_revoke_document_training_on_rights_change()
  FROM PUBLIC, anon, authenticated;
