-- BERSA source corpus: remove fixed admission and total-capacity ceilings.
-- Transport is chunked by the application for reliability; corpus size is not capped.
CREATE OR REPLACE FUNCTION public.bersa_sync_source_candidates(
  p_dossier_id text,
  p_candidates jsonb,
  p_maximum integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_item jsonb;
  v_processed integer := 0;
  v_count integer; -- Report-only count; no fixed capacity is enforced.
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
    THEN
    RAISE EXCEPTION 'Invalid BERSA source registry synchronization request';
  END IF;

  -- Serialize writes per dossier to keep concurrent discovery batches consistent.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_dossier_id, 0));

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

    v_processed := v_processed + 1;
  END LOOP;

  SELECT count(*) INTO v_count
  FROM public.bersa_ai_source_candidates WHERE dossier_id = p_dossier_id;

  RETURN jsonb_build_object(
    'dossierId', p_dossier_id,
    'processed', v_processed,
    'total', v_count,
    'trainingEligible', false
  );
END;
$$;


