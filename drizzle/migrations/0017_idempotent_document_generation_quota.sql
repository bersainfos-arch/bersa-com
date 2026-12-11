-- A complete progressive document generation is counted once, even when
-- the client streams the plan and many subsequent sections as separate requests.
CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_document_generation_once
  ON public.ai_usage (user_id, conversation_id, quota_period)
  WHERE usage_type = 'document_generation' AND conversation_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.consume_ai_generation(_generation_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim int;
  used int;
  uid uuid := auth.uid();
  already_counted boolean;
  period date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF _generation_id IS NULL THEN
    RAISE EXCEPTION 'generation id required';
  END IF;

  -- Serialize quota reservations per user to avoid concurrent over-consumption.
  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  lim := current_daily_limit(uid);
  SELECT EXISTS (
    SELECT 1 FROM ai_usage
    WHERE user_id = uid
      AND conversation_id = _generation_id
      AND usage_type = 'document_generation'
      AND quota_period = period
  ) INTO already_counted;

  SELECT count(*) INTO used
  FROM ai_usage
  WHERE user_id = uid AND quota_period = period;

  IF already_counted THEN
    RETURN json_build_object('ok', true, 'used', used, 'limit', lim, 'reused', true);
  END IF;

  IF used >= lim THEN
    RETURN json_build_object('ok', false, 'used', used, 'limit', lim, 'reused', false);
  END IF;

  INSERT INTO ai_usage (user_id, conversation_id, usage_type, quota_period)
  VALUES (uid, _generation_id, 'document_generation', period)
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO used
  FROM ai_usage
  WHERE user_id = uid AND quota_period = period;

  RETURN json_build_object('ok', true, 'used', used, 'limit', lim, 'reused', false);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_ai_generation(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.consume_ai_generation(uuid) TO authenticated;
