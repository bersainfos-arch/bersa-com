-- Transactional, server-only control plane for BERSA model version promotion.
-- Storage remains the immutable artifact payload store; PostgreSQL is the
-- authoritative source for version state and the active-version pointer.

CREATE TABLE IF NOT EXISTS public.bersa_ai_model_versions (
  model_name text NOT NULL,
  version_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('candidate', 'validated', 'active', 'archived')),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (model_name, version_id),
  CHECK (length(model_name) BETWEEN 1 AND 120),
  CHECK (version_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$'),
  CHECK (record->>'format' = 'BERSA-MODEL-VERSION'),
  CHECK (record->>'modelName' = model_name),
  CHECK (record->>'versionId' = version_id)
);

CREATE TABLE IF NOT EXISTS public.bersa_ai_model_registry (
  model_name text PRIMARY KEY CHECK (length(model_name) BETWEEN 1 AND 120),
  active_version_id text,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  active_reason text NOT NULL DEFAULT 'promotion' CHECK (active_reason IN ('promotion', 'rollback')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bersa_ai_model_registry_active_fk
    FOREIGN KEY (model_name, active_version_id)
    REFERENCES public.bersa_ai_model_versions(model_name, version_id)
    DEFERRABLE INITIALLY DEFERRED
);

ALTER TABLE public.bersa_ai_model_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bersa_ai_model_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bersa_ai_model_versions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.bersa_ai_model_registry FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bersa_ai_model_versions TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.bersa_ai_model_registry TO service_role;

CREATE OR REPLACE FUNCTION public.bersa_register_model_version(p_record jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_model text;
  v_id text;
BEGIN
  IF jsonb_typeof(p_record) IS DISTINCT FROM 'object'
     OR p_record->>'format' IS DISTINCT FROM 'BERSA-MODEL-VERSION'
     OR p_record->>'schemaVersion' IS DISTINCT FROM '1'
     OR p_record->>'status' IS DISTINCT FROM 'candidate'
     OR p_record->'validation' IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'Invalid BERSA candidate version record';
  END IF;
  v_model := p_record->>'modelName';
  v_id := p_record->>'versionId';
  IF v_model IS NULL OR length(v_model) NOT BETWEEN 1 AND 120
     OR v_id IS NULL OR v_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$' THEN
    RAISE EXCEPTION 'Invalid BERSA model name or version ID';
  END IF;

  INSERT INTO public.bersa_ai_model_versions(model_name, version_id, status, record)
  VALUES (v_model, v_id, 'candidate', p_record);
  INSERT INTO public.bersa_ai_model_registry(model_name)
  VALUES (v_model) ON CONFLICT (model_name) DO NOTHING;
  RETURN p_record;
END;
$$;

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
  IF jsonb_typeof(p_validation) IS DISTINCT FROM 'object'
     OR p_validation->>'passed' IS DISTINCT FROM 'true'
     OR jsonb_typeof(p_validation->'languageCoverage') IS DISTINCT FROM 'array'
     OR CASE WHEN jsonb_typeof(p_validation->'languageCoverage') = 'array' THEN jsonb_array_length(p_validation->'languageCoverage') ELSE 0 END < 1
     OR jsonb_typeof(p_validation->'dossierCoverage') IS DISTINCT FROM 'array'
     OR CASE WHEN jsonb_typeof(p_validation->'dossierCoverage') = 'array' THEN jsonb_array_length(p_validation->'dossierCoverage') ELSE 0 END < 1
     OR COALESCE((p_validation->>'validationExamples')::bigint, 0) < 1
     OR COALESCE((p_validation->>'validationLoss')::numeric, -1) < 0
     OR COALESCE((p_validation->>'validationPerplexity')::numeric, 0) < 1
     OR NULLIF(btrim(p_validation->>'evaluatedAt'), '') IS NULL THEN
    RAISE EXCEPTION 'A valid passing BERSA model evaluation report is required';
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
  VALUES (p_model_name) ON CONFLICT (model_name) DO NOTHING;

  SELECT revision, active_version_id
    INTO v_revision, v_previous
  FROM public.bersa_ai_model_registry
  WHERE model_name = p_model_name
  FOR UPDATE;

  IF v_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'BERSA model registry revision conflict: expected %, actual %',
      p_expected_revision, v_revision
      USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_target
  FROM public.bersa_ai_model_versions
  WHERE model_name = p_model_name AND version_id = p_version_id
  FOR UPDATE;

  IF NOT FOUND OR v_target.record->'validation'->>'passed' IS DISTINCT FROM 'true'
     OR (p_reason = 'promotion' AND v_target.status <> 'validated')
     OR (p_reason = 'rollback' AND v_target.status NOT IN ('validated', 'archived', 'active')) THEN
    RAISE EXCEPTION 'BERSA target must be a validated version of this model';
  END IF;

  IF v_previous IS NOT NULL AND v_previous <> p_version_id THEN
    UPDATE public.bersa_ai_model_versions
    SET status = 'archived',
        record = record || jsonb_build_object('status', 'archived'),
        updated_at = now()
    WHERE model_name = p_model_name AND version_id = v_previous AND status = 'active';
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
    'reason', p_reason,
    'previousVersionId', v_previous,
    'revision', revision
  ) INTO v_pointer;

  RETURN v_pointer;
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_active_model_version(p_model_name text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $
  SELECT jsonb_build_object(
    'pointer', CASE WHEN r.active_version_id IS NULL THEN NULL ELSE jsonb_build_object(
      'format', 'BERSA-ACTIVE-MODEL',
      'schemaVersion', 1,
      'modelName', r.model_name,
      'versionId', r.active_version_id,
      'changedAt', r.updated_at,
      'reason', r.active_reason,
      'revision', r.revision
    ) END,
    'version', v.record,
    'revision', r.revision
  )
  FROM public.bersa_ai_model_registry r
  LEFT JOIN public.bersa_ai_model_versions v
    ON v.model_name = r.model_name AND v.version_id = r.active_version_id
  WHERE r.model_name = p_model_name;
$;

REVOKE ALL ON FUNCTION public.bersa_register_model_version(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_validate_model_version(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_transition_active_model(text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_active_model_version(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_register_model_version(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_validate_model_version(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_transition_active_model(text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_active_model_version(text) TO service_role;

     OR p_expected_revision IS NULL OR p_expected_revision < 0
     OR p_reason IS NULL OR p_reason NOT IN ('promotion', 'rollback') THEN
    RAISE EXCEPTION 'Invalid BERSA model transition arguments';
  END IF;

  INSERT INTO public.bersa_ai_model_registry(model_name)
  VALUES (p_model_name) ON CONFLICT (model_name) DO NOTHING;

  SELECT revision, active_version_id
    INTO v_revision, v_previous
  FROM public.bersa_ai_model_registry
  WHERE model_name = p_model_name
  FOR UPDATE;

  IF v_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'BERSA model registry revision conflict: expected %, actual %',
      p_expected_revision, v_revision
      USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_target
  FROM public.bersa_ai_model_versions
  WHERE model_name = p_model_name AND version_id = p_version_id
  FOR UPDATE;

  IF NOT FOUND OR v_target.record->'validation'->>'passed' <> 'true'
     OR (p_reason = 'promotion' AND v_target.status <> 'validated')
     OR (p_reason = 'rollback' AND v_target.status NOT IN ('validated', 'archived', 'active')) THEN
    RAISE EXCEPTION 'BERSA target must be a validated version of this model';
  END IF;

  IF v_previous IS NOT NULL AND v_previous <> p_version_id THEN
    UPDATE public.bersa_ai_model_versions
    SET status = 'archived',
        record = record || jsonb_build_object('status', 'archived'),
        updated_at = now()
    WHERE model_name = p_model_name AND version_id = v_previous AND status = 'active';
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
    'reason', p_reason,
    'previousVersionId', v_previous,
    'revision', revision
  ) INTO v_pointer;

  RETURN v_pointer;
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_get_active_model_version(p_model_name text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $
  SELECT jsonb_build_object(
    'pointer', CASE WHEN r.active_version_id IS NULL THEN NULL ELSE jsonb_build_object(
      'format', 'BERSA-ACTIVE-MODEL',
      'schemaVersion', 1,
      'modelName', r.model_name,
      'versionId', r.active_version_id,
      'changedAt', r.updated_at,
      'reason', r.active_reason,
      'revision', r.revision
    ) END,
    'version', v.record,
    'revision', r.revision
  )
  FROM public.bersa_ai_model_registry r
  LEFT JOIN public.bersa_ai_model_versions v
    ON v.model_name = r.model_name AND v.version_id = r.active_version_id
  WHERE r.model_name = p_model_name;
$;

REVOKE ALL ON FUNCTION public.bersa_register_model_version(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_validate_model_version(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_transition_active_model(text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_get_active_model_version(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_register_model_version(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_validate_model_version(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_transition_active_model(text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_get_active_model_version(text) TO service_role;
