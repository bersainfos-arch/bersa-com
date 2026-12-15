-- Append-only, server-controlled rights-review ledger for BERSA-LM source candidates.
-- Approval is a legal review decision, not permission to ingest full text or train.
CREATE TABLE IF NOT EXISTS public.bersa_ai_source_rights_reviews (
  event_sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE NOT NULL,
  review_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id text NOT NULL,
  candidate_id text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'revoked')),
  authorization text NOT NULL CHECK (authorization IN (
    'public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'explicit-permission'
  )),
  reviewer_id text NOT NULL CHECK (length(trim(reviewer_id)) BETWEEN 1 AND 120),
  evidence_url text NOT NULL CHECK (
    evidence_url ~ '^https?://' AND length(evidence_url) <= 2048
  ),
  evidence_description text NOT NULL CHECK (
    length(trim(evidence_description)) BETWEEN 10 AND 2000
  ),
  commercial_use_confirmed boolean NOT NULL DEFAULT false,
  derivative_use_confirmed boolean NOT NULL DEFAULT false,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  supersedes_review_id uuid REFERENCES public.bersa_ai_source_rights_reviews(review_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (dossier_id, candidate_id)
    REFERENCES public.bersa_ai_source_candidates(dossier_id, candidate_id),
  CHECK (
    decision <> 'approved'
    OR (commercial_use_confirmed = true AND derivative_use_confirmed = true)
  )
);

CREATE INDEX IF NOT EXISTS bersa_ai_rights_reviews_candidate_idx
  ON public.bersa_ai_source_rights_reviews
    (dossier_id, candidate_id, event_sequence DESC);

ALTER TABLE public.bersa_ai_source_rights_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bersa_ai_source_rights_reviews FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bersa_record_source_rights_review(
  p_dossier_id text,
  p_candidate_id text,
  p_decision text,
  p_authorization text,
  p_reviewer_id text,
  p_evidence_url text,
  p_evidence_description text,
  p_commercial_use_confirmed boolean,
  p_derivative_use_confirmed boolean,
  p_supersedes_review_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_review public.bersa_ai_source_rights_reviews%ROWTYPE;
BEGIN
  IF p_dossier_id IS NULL OR p_candidate_id IS NULL OR p_dossier_id NOT IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  ) OR p_candidate_id !~ '^[a-f0-9]{64}
    OR p_decision NOT IN ('approved', 'rejected', 'revoked')
    OR p_authorization NOT IN ('public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'explicit-permission')
    OR p_reviewer_id IS NULL OR length(trim(p_reviewer_id)) NOT BETWEEN 1 AND 120
    OR p_evidence_url IS NULL OR p_evidence_url !~ '^https?://' OR length(p_evidence_url) > 2048
    OR p_evidence_description IS NULL OR length(trim(p_evidence_description)) NOT BETWEEN 10 AND 2000
    OR p_commercial_use_confirmed IS NULL OR p_derivative_use_confirmed IS NULL
    OR (p_decision = 'approved' AND
        (p_commercial_use_confirmed IS DISTINCT FROM true OR p_derivative_use_confirmed IS DISTINCT FROM true)) THEN
    RAISE EXCEPTION 'Invalid BERSA source rights-review decision';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_dossier_id || ':' || p_candidate_id, 0));

  IF NOT EXISTS (
    SELECT 1 FROM public.bersa_ai_source_candidates
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
  ) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;

  IF p_supersedes_review_id IS DISTINCT FROM (
    SELECT review_id FROM public.bersa_ai_source_rights_reviews
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
    ORDER BY event_sequence DESC LIMIT 1
  ) THEN
    RAISE EXCEPTION 'BERSA rights review is stale; reload the latest decision before updating';
  END IF;

  INSERT INTO public.bersa_ai_source_rights_reviews (
    dossier_id, candidate_id, decision, authorization, reviewer_id,
    evidence_url, evidence_description, commercial_use_confirmed,
    derivative_use_confirmed, supersedes_review_id
  ) VALUES (
    p_dossier_id, p_candidate_id, p_decision, p_authorization, trim(p_reviewer_id),
    p_evidence_url, trim(p_evidence_description), p_commercial_use_confirmed,
    p_derivative_use_confirmed, p_supersedes_review_id
  ) RETURNING * INTO v_review;

  UPDATE public.bersa_ai_source_candidates
  SET review_status = CASE
    WHEN p_decision = 'approved' THEN 'approved'
    WHEN p_decision = 'revoked' THEN 'rejected'
    ELSE 'rejected'
  END,
  updated_at = now()
  WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id;

  RETURN jsonb_build_object(
    'reviewId', v_review.review_id,
    'dossierId', v_review.dossier_id,
    'candidateId', v_review.candidate_id,
    'decision', v_review.decision,
    'authorization', v_review.authorization,
    'reviewerId', v_review.reviewer_id,
    'reviewedAt', v_review.reviewed_at,
    'evidenceUrl', v_review.evidence_url,
    'evidenceDescription', v_review.evidence_description,
    'commercialUseConfirmed', v_review.commercial_use_confirmed,
    'derivativeUseConfirmed', v_review.derivative_use_confirmed,
    'trainingEligible', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_source_rights_review(
  p_dossier_id text,
  p_candidate_id text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_dossier_id IS NULL OR p_candidate_id IS NULL OR p_dossier_id NOT IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  ) OR p_candidate_id !~ '^[a-f0-9]{64}
    RAISE EXCEPTION 'Invalid BERSA source rights-review lookup';
  END IF;

  RETURN coalesce((
    SELECT jsonb_build_object(
      'reviewId', review_id,
      'dossierId', dossier_id,
      'candidateId', candidate_id,
      'decision', decision,
      'authorization', authorization,
      'reviewerId', reviewer_id,
      'reviewedAt', reviewed_at,
      'evidenceUrl', evidence_url,
      'evidenceDescription', evidence_description,
      'commercialUseConfirmed', commercial_use_confirmed,
      'derivativeUseConfirmed', derivative_use_confirmed,
      'trainingEligible', false
    )
    FROM public.bersa_ai_source_rights_reviews
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
    ORDER BY event_sequence DESC
    LIMIT 1
  ), 'null'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_source_rights_review(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_source_rights_review(text, text) TO service_role;

    OR p_decision NOT IN ('approved', 'rejected', 'revoked')
    OR p_authorization NOT IN ('public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'explicit-permission')
    OR p_reviewer_id IS NULL OR length(trim(p_reviewer_id)) NOT BETWEEN 1 AND 120
    OR p_evidence_url IS NULL OR p_evidence_url !~ '^https?://' OR length(p_evidence_url) > 2048
    OR p_evidence_description IS NULL OR length(trim(p_evidence_description)) NOT BETWEEN 10 AND 2000
    OR p_commercial_use_confirmed IS NULL OR p_derivative_use_confirmed IS NULL
    OR (p_decision = 'approved' AND
        (p_commercial_use_confirmed IS DISTINCT FROM true OR p_derivative_use_confirmed IS DISTINCT FROM true)) THEN
    RAISE EXCEPTION 'Invalid BERSA source rights-review decision';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_dossier_id || ':' || p_candidate_id, 0));

  IF NOT EXISTS (
    SELECT 1 FROM public.bersa_ai_source_candidates
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
  ) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;

  IF p_supersedes_review_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.bersa_ai_source_rights_reviews
    WHERE review_id = p_supersedes_review_id
      AND dossier_id = p_dossier_id AND candidate_id = p_candidate_id
  ) THEN
    RAISE EXCEPTION 'Superseded BERSA rights review does not match candidate';
  END IF;

  INSERT INTO public.bersa_ai_source_rights_reviews (
    dossier_id, candidate_id, decision, authorization, reviewer_id,
    evidence_url, evidence_description, commercial_use_confirmed,
    derivative_use_confirmed, supersedes_review_id
  ) VALUES (
    p_dossier_id, p_candidate_id, p_decision, p_authorization, trim(p_reviewer_id),
    p_evidence_url, trim(p_evidence_description), p_commercial_use_confirmed,
    p_derivative_use_confirmed, p_supersedes_review_id
  ) RETURNING * INTO v_review;

  UPDATE public.bersa_ai_source_candidates
  SET review_status = CASE
    WHEN p_decision = 'approved' THEN 'approved'
    WHEN p_decision = 'revoked' THEN 'rejected'
    ELSE 'rejected'
  END,
  updated_at = now()
  WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id;

  RETURN jsonb_build_object(
    'reviewId', v_review.review_id,
    'dossierId', v_review.dossier_id,
    'candidateId', v_review.candidate_id,
    'decision', v_review.decision,
    'authorization', v_review.authorization,
    'reviewerId', v_review.reviewer_id,
    'reviewedAt', v_review.reviewed_at,
    'evidenceUrl', v_review.evidence_url,
    'evidenceDescription', v_review.evidence_description,
    'commercialUseConfirmed', v_review.commercial_use_confirmed,
    'derivativeUseConfirmed', v_review.derivative_use_confirmed,
    'trainingEligible', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_source_rights_review(
  p_dossier_id text,
  p_candidate_id text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_dossier_id NOT IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  ) OR p_candidate_id !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid BERSA source rights-review lookup';
  END IF;

  RETURN coalesce((
    SELECT jsonb_build_object(
      'reviewId', review_id,
      'dossierId', dossier_id,
      'candidateId', candidate_id,
      'decision', decision,
      'authorization', authorization,
      'reviewerId', reviewer_id,
      'reviewedAt', reviewed_at,
      'evidenceUrl', evidence_url,
      'evidenceDescription', evidence_description,
      'commercialUseConfirmed', commercial_use_confirmed,
      'derivativeUseConfirmed', derivative_use_confirmed,
      'trainingEligible', false
    )
    FROM public.bersa_ai_source_rights_reviews
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
    ORDER BY reviewed_at DESC, created_at DESC
    LIMIT 1
  ), 'null'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_source_rights_review(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_source_rights_review(text, text) TO service_role;
 THEN
    RAISE EXCEPTION 'Invalid BERSA source rights-review lookup';
  END IF;

  RETURN coalesce((
    SELECT jsonb_build_object(
      'reviewId', review_id,
      'dossierId', dossier_id,
      'candidateId', candidate_id,
      'decision', decision,
      'authorization', authorization,
      'reviewerId', reviewer_id,
      'reviewedAt', reviewed_at,
      'evidenceUrl', evidence_url,
      'evidenceDescription', evidence_description,
      'commercialUseConfirmed', commercial_use_confirmed,
      'derivativeUseConfirmed', derivative_use_confirmed,
      'trainingEligible', false
    )
    FROM public.bersa_ai_source_rights_reviews
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
    ORDER BY reviewed_at DESC, created_at DESC
    LIMIT 1
  ), 'null'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_source_rights_review(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_source_rights_review(text, text) TO service_role;

    OR p_decision NOT IN ('approved', 'rejected', 'revoked')
    OR p_authorization NOT IN ('public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'explicit-permission')
    OR p_reviewer_id IS NULL OR length(trim(p_reviewer_id)) NOT BETWEEN 1 AND 120
    OR p_evidence_url IS NULL OR p_evidence_url !~ '^https?://' OR length(p_evidence_url) > 2048
    OR p_evidence_description IS NULL OR length(trim(p_evidence_description)) NOT BETWEEN 10 AND 2000
    OR p_commercial_use_confirmed IS NULL OR p_derivative_use_confirmed IS NULL
    OR (p_decision = 'approved' AND
        (p_commercial_use_confirmed IS DISTINCT FROM true OR p_derivative_use_confirmed IS DISTINCT FROM true)) THEN
    RAISE EXCEPTION 'Invalid BERSA source rights-review decision';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_dossier_id || ':' || p_candidate_id, 0));

  IF NOT EXISTS (
    SELECT 1 FROM public.bersa_ai_source_candidates
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
  ) THEN
    RAISE EXCEPTION 'BERSA source candidate does not exist';
  END IF;

  IF p_supersedes_review_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.bersa_ai_source_rights_reviews
    WHERE review_id = p_supersedes_review_id
      AND dossier_id = p_dossier_id AND candidate_id = p_candidate_id
  ) THEN
    RAISE EXCEPTION 'Superseded BERSA rights review does not match candidate';
  END IF;

  INSERT INTO public.bersa_ai_source_rights_reviews (
    dossier_id, candidate_id, decision, authorization, reviewer_id,
    evidence_url, evidence_description, commercial_use_confirmed,
    derivative_use_confirmed, supersedes_review_id
  ) VALUES (
    p_dossier_id, p_candidate_id, p_decision, p_authorization, trim(p_reviewer_id),
    p_evidence_url, trim(p_evidence_description), p_commercial_use_confirmed,
    p_derivative_use_confirmed, p_supersedes_review_id
  ) RETURNING * INTO v_review;

  UPDATE public.bersa_ai_source_candidates
  SET review_status = CASE
    WHEN p_decision = 'approved' THEN 'approved'
    WHEN p_decision = 'revoked' THEN 'rejected'
    ELSE 'rejected'
  END,
  updated_at = now()
  WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id;

  RETURN jsonb_build_object(
    'reviewId', v_review.review_id,
    'dossierId', v_review.dossier_id,
    'candidateId', v_review.candidate_id,
    'decision', v_review.decision,
    'authorization', v_review.authorization,
    'reviewerId', v_review.reviewer_id,
    'reviewedAt', v_review.reviewed_at,
    'evidenceUrl', v_review.evidence_url,
    'evidenceDescription', v_review.evidence_description,
    'commercialUseConfirmed', v_review.commercial_use_confirmed,
    'derivativeUseConfirmed', v_review.derivative_use_confirmed,
    'trainingEligible', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_source_rights_review(
  p_dossier_id text,
  p_candidate_id text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_dossier_id NOT IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  ) OR p_candidate_id !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid BERSA source rights-review lookup';
  END IF;

  RETURN coalesce((
    SELECT jsonb_build_object(
      'reviewId', review_id,
      'dossierId', dossier_id,
      'candidateId', candidate_id,
      'decision', decision,
      'authorization', authorization,
      'reviewerId', reviewer_id,
      'reviewedAt', reviewed_at,
      'evidenceUrl', evidence_url,
      'evidenceDescription', evidence_description,
      'commercialUseConfirmed', commercial_use_confirmed,
      'derivativeUseConfirmed', derivative_use_confirmed,
      'trainingEligible', false
    )
    FROM public.bersa_ai_source_rights_reviews
    WHERE dossier_id = p_dossier_id AND candidate_id = p_candidate_id
    ORDER BY reviewed_at DESC, created_at DESC
    LIMIT 1
  ), 'null'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_source_rights_review(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_record_source_rights_review(text, text, text, text, text, text, text, boolean, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_source_rights_review(text, text) TO service_role;
