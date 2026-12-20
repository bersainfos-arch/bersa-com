-- Exact source-candidate lookup avoids the old 5,000-row registry ceiling
-- when an older/manual quarantine document is added to a large corpus.
CREATE OR REPLACE FUNCTION public.bersa_get_source_candidates_by_ids(
  p_dossier_id text,
  p_candidate_ids text[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_dossier_id NOT IN ('general','education','science','mathematics','law-governance','history-culture','technology','economy-development','health','environment')
    OR p_candidate_ids IS NULL
    OR cardinality(p_candidate_ids) NOT BETWEEN 1 AND 100
    OR EXISTS (SELECT 1 FROM unnest(p_candidate_ids) AS id WHERE id !~ '^[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'Invalid BERSA exact source-candidate lookup';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'dossierId', dossier_id,
      'candidateId', candidate_id,
      'canonicalUrl', canonical_url,
      'title', title,
      'provider', provider,
      'excerpt', excerpt,
      'publishedAt', published_at,
      'firstDiscoveredAt', first_discovered_at,
      'lastDiscoveredAt', last_discovered_at,
      'discoveryCount', discovery_count,
      'status', review_status,
      'trainingEligible', training_eligible
    ))
    FROM public.bersa_ai_source_candidates
    WHERE dossier_id = p_dossier_id AND candidate_id = ANY(p_candidate_ids)
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.bersa_get_source_candidates_by_ids(text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bersa_get_source_candidates_by_ids(text, text[])
  TO service_role;
