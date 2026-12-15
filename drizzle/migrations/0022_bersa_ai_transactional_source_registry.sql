-- Transactional, metadata-only source candidate registry for BERSA-LM.
-- No full text, personal data, or training-eligible material is stored here.
-- PostgreSQL is authoritative; all access is through service-role-only RPCs.

CREATE TABLE IF NOT EXISTS public.bersa_ai_source_candidates (
  dossier_id text NOT NULL CHECK (dossier_id IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  )),
  candidate_id text NOT NULL CHECK (candidate_id ~ '^[a-f0-9]{64}$'),
  canonical_url text NOT NULL CHECK (
    canonical_url ~ '^https?://' AND length(canonical_url) BETWEEN 10 AND 2048
  ),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 120),
  excerpt text NOT NULL DEFAULT '' CHECK (length(excerpt) <= 2000),
  published_at timestamptz,
  first_discovered_at timestamptz NOT NULL,
  last_discovered_at timestamptz NOT NULL,
  discovery_count integer NOT NULL DEFAULT 1 CHECK (discovery_count > 0),
  review_status text NOT NULL DEFAULT 'discovered' CHECK (
    review_status IN ('discovered', 'verification_pending', 'rights_review_pending',
                      'approved', 'rejected', 'unavailable')
  ),
  training_eligible boolean NOT NULL DEFAULT false CHECK (training_eligible = false),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dossier_id, candidate_id),
  UNIQUE (dossier_id, canonical_url)
);

CREATE INDEX IF NOT EXISTS bersa_ai_source_candidates_review_idx
  ON public.bersa_ai_source_candidates (dossier_id, review_status, last_discovered_at DESC);

ALTER TABLE public.bersa_ai_source_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bersa_ai_source_candidates FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bersa_sync_source_candidates(
  p_dossier_id text,
  p_candidates jsonb,
  p_maximum integer DEFAULT 50000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_item jsonb;
  v_inserted integer := 0;
  v_refreshed integer := 0;
  v_count integer;
  v_candidate_id text;
  v_url text;
  v_title text;
  v_provider text;
  v_excerpt text;
  v_published timestamptz;
  v_first timestamptz;
  v_last timestamptz;
  v_rows integer;
BEGIN
  IF p_dossier_id IS NULL OR p_dossier_id NOT IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  ) OR jsonb_typeof(p_candidates) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_candidates) > 1000
    OR p_maximum IS NULL OR p_maximum < 1 OR p_maximum > 250000 THEN
    RAISE EXCEPTION 'Invalid BERSA source registry synchronization request';
  END IF;

  FOREACH v_item IN ARRAY ARRAY(SELECT jsonb_array_elements(p_candidates))
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
      OR v_item->>'dossierId' IS DISTINCT FROM p_dossier_id
      OR v_item->>'trainingEligible' IS DISTINCT FROM 'false'
      OR v_item->>'discoveryStatus' IS DISTINCT FROM 'candidate_only' THEN
      RAISE EXCEPTION 'Only quarantined metadata candidates may enter the BERSA registry';
    END IF;

    v_candidate_id := v_item->>'candidateId';
    v_url := v_item->>'canonicalUrl';
    v_title := left(coalesce(v_item->>'title', ''), 300);
    v_provider := left(coalesce(v_item->>'provider', ''), 120);
    v_excerpt := left(coalesce(v_item->>'excerpt', ''), 2000);

    IF v_candidate_id IS NULL OR v_candidate_id !~ '^[a-f0-9]{64}$'
      OR v_url IS NULL OR v_url !~ '^https?://' OR length(v_url) > 2048
      OR v_title = '' OR v_provider = '' THEN
      RAISE EXCEPTION 'Invalid BERSA candidate metadata';
    END IF;

    BEGIN
      v_first := coalesce((v_item->>'firstDiscoveredAt')::timestamptz, now());
      v_last := coalesce((v_item->>'lastDiscoveredAt')::timestamptz, now());
      v_published := nullif(v_item->>'publishedAt', '')::timestamptz;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Invalid BERSA candidate timestamp';
    END;

    INSERT INTO public.bersa_ai_source_candidates (
      dossier_id, candidate_id, canonical_url, title, provider, excerpt,
      published_at, first_discovered_at, last_discovered_at, discovery_count,
      review_status, training_eligible
    ) VALUES (
      p_dossier_id, v_candidate_id, v_url, v_title, v_provider, v_excerpt,
      v_published, v_first, v_last, 1, 'discovered', false
    )
    ON CONFLICT (dossier_id, canonical_url) DO UPDATE SET
      title = EXCLUDED.title,
      provider = EXCLUDED.provider,
      excerpt = EXCLUDED.excerpt,
      published_at = coalesce(EXCLUDED.published_at, bersa_ai_source_candidates.published_at),
      last_discovered_at = greatest(EXCLUDED.last_discovered_at, bersa_ai_source_candidates.last_discovered_at),
      discovery_count = bersa_ai_source_candidates.discovery_count + 1,
      updated_at = now()
    WHERE bersa_ai_source_candidates.candidate_id = EXCLUDED.candidate_id;

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'BERSA candidate URL and identity conflict';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.bersa_ai_source_candidates
      WHERE dossier_id = p_dossier_id AND candidate_id = v_candidate_id
        AND created_at = updated_at
    ) THEN
      v_inserted := v_inserted + 1;
    ELSE
      v_refreshed := v_refreshed + 1;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_count
  FROM public.bersa_ai_source_candidates WHERE dossier_id = p_dossier_id;

  IF v_count > p_maximum THEN
    RAISE EXCEPTION 'BERSA candidate registry capacity exceeded; transaction rolled back';
  END IF;

  RETURN jsonb_build_object(
    'dossierId', p_dossier_id,
    'insertedOrRefreshed', v_inserted + v_refreshed,
    'total', v_count,
    'trainingEligible', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bersa_list_source_candidates(
  p_dossier_id text,
  p_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_dossier_id IS NULL OR p_dossier_id NOT IN (
    'general', 'education', 'science', 'mathematics', 'law-governance',
    'history-culture', 'technology', 'economy-development', 'health', 'environment'
  ) OR p_limit IS NULL OR p_limit < 1 OR p_limit > 5000 THEN
    RAISE EXCEPTION 'Invalid BERSA source registry read request';
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(candidate) ORDER BY candidate.last_discovered_at DESC, candidate.candidate_id)
    FROM (
      SELECT dossier_id AS "dossierId", candidate_id AS "candidateId",
        canonical_url AS "canonicalUrl", title, provider, excerpt,
        published_at AS "publishedAt", first_discovered_at AS "firstDiscoveredAt",
        last_discovered_at AS "lastDiscoveredAt", discovery_count AS "discoveryCount",
        review_status AS status, training_eligible AS "trainingEligible"
      FROM public.bersa_ai_source_candidates
      WHERE dossier_id = p_dossier_id
      ORDER BY last_discovered_at DESC, candidate_id
      LIMIT p_limit
    ) candidate
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_sync_source_candidates(text, jsonb, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bersa_list_source_candidates(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_sync_source_candidates(text, jsonb, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.bersa_list_source_candidates(text, integer) TO service_role;
