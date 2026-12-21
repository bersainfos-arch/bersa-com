-- Separate artifact integrity validation from explicit model-quality approval.
-- Integrity-only candidates may be stored as validated, but cannot be promoted.

CREATE OR REPLACE FUNCTION public.bersa_validate_model_version(
  p_model_name text,
  p_version_id text,
  p_validation jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_record jsonb;
BEGIN
  IF p_model_name IS NULL OR length(p_model_name) NOT BETWEEN 1 AND 120
     OR p_version_id IS NULL OR p_version_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$'
     OR jsonb_typeof(p_validation) IS DISTINCT FROM 'object'
     OR p_validation->>'passed' IS DISTINCT FROM 'true'
     OR jsonb_typeof(p_validation->'promotionEligible') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_validation->'languageCoverage') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_validation->'dossierCoverage') IS DISTINCT FROM 'array'
     OR (CASE WHEN jsonb_typeof(p_validation->'languageCoverage') = 'array'
          THEN jsonb_array_length(p_validation->'languageCoverage') ELSE 0 END) < 1
     OR (CASE WHEN jsonb_typeof(p_validation->'dossierCoverage') = 'array'
          THEN jsonb_array_length(p_validation->'dossierCoverage') ELSE 0 END) < 1
     OR COALESCE((p_validation->>'validationExamples')::bigint, 0) < 1
     OR COALESCE((p_validation->>'validationLoss')::numeric, -1) < 0
     OR COALESCE((p_validation->>'validationPerplexity')::numeric, 0) < 1
     OR NULLIF(btrim(p_validation->>'evaluatedAt'), '') IS NULL THEN
    RAISE EXCEPTION 'A valid BERSA integrity validation report is required';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_validation->'languageCoverage') AS coverage(value)
    WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR btrim(value #>> '{}') = ''
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_validation->'dossierCoverage') AS coverage(value)
    WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR btrim(value #>> '{}') = ''
  ) THEN
    RAISE EXCEPTION 'BERSA validation coverage entries must be non-empty strings';
  END IF;

  BEGIN
    PERFORM (p_validation->>'evaluatedAt')::timestamptz;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Validation report timestamp must be valid';
  END;

  UPDATE public.bersa_ai_model_versions
  SET status = 'validated',
      record = record || jsonb_build_object('status', 'validated', 'validation', p_validation),
      updated_at = now()
  WHERE model_name = p_model_name
    AND version_id = p_version_id
    AND status = 'candidate'
  RETURNING record INTO v_record;

  IF v_record IS NULL THEN
    RAISE EXCEPTION 'Only an existing candidate BERSA version can be validated';
  END IF;

  RETURN v_record;
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_transition_active_model(
  p_model_name text,
  p_version_id text,
  p_expected_revision bigint,
  p_reason text DEFAULT 'promotion'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_revision bigint;
  v_previous text;
  v_target public.bersa_ai_model_versions%ROWTYPE;
  v_pointer jsonb;
BEGIN
  IF p_model_name IS NULL OR length(p_model_name) NOT BETWEEN 1 AND 120
     OR p_version_id IS NULL OR p_version_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$'
     OR p_expected_revision IS NULL OR p_expected_revision < 0
     OR p_reason IS NULL OR p_reason NOT IN ('promotion', 'rollback') THEN
    RAISE EXCEPTION 'Invalid BERSA model transition arguments';
  END IF;

  INSERT INTO public.bersa_ai_model_registry(model_name)
  VALUES (p_model_name)
  ON CONFLICT (model_name) DO NOTHING;

  SELECT revision, active_version_id
    INTO v_revision, v_previous
  FROM public.bersa_ai_model_registry
  WHERE model_name = p_model_name
  FOR UPDATE;

  IF v_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'BERSA model registry revision conflict: expected %, actual %',
      p_expected_revision, v_revision USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_target
  FROM public.bersa_ai_model_versions
  WHERE model_name = p_model_name AND version_id = p_version_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BERSA target version does not exist for this model';
  END IF;

  IF v_target.record->'validation'->>'passed' IS DISTINCT FROM 'true'
     OR (p_reason = 'promotion' AND (
       v_target.status <> 'validated'
       OR v_target.record->'validation'->>'promotionEligible' IS DISTINCT FROM 'true'
     ))
     OR (p_reason = 'rollback' AND v_target.status NOT IN ('validated', 'archived', 'active')) THEN
    RAISE EXCEPTION 'BERSA promotion requires explicit passing model-quality approval';
  END IF;

  IF v_previous IS NOT NULL AND v_previous <> p_version_id THEN
    UPDATE public.bersa_ai_model_versions
    SET status = 'archived',
        record = record || jsonb_build_object('status', 'archived'),
        updated_at = now()
    WHERE model_name = p_model_name AND version_id = v_previous AND status = 'active';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Current BERSA active version metadata is inconsistent';
    END IF;
  END IF;

  UPDATE public.bersa_ai_model_versions
  SET status = 'active',
      record = record || jsonb_build_object('status', 'active'),
      updated_at = now()
  WHERE model_name = p_model_name AND version_id = p_version_id;

  UPDATE public.bersa_ai_model_registry
  SET active_version_id = p_version_id,
      active_reason = p_reason,
      revision = revision + 1,
      updated_at = now()
  WHERE model_name = p_model_name
  RETURNING jsonb_build_object(
    'format', 'BERSA-ACTIVE-MODEL',
    'schemaVersion', 1,
    'modelName', model_name,
    'versionId', active_version_id,
    'changedAt', updated_at,
    'reason', active_reason,
    'previousVersionId', v_previous,
    'revision', revision
  ) INTO v_pointer;

  RETURN v_pointer;
END;
$$;
