-- Restrict exposed helper RPCs to the caller's own identity.
-- RLS policies and quota reservation functions pass auth.uid(), so existing
-- application behavior is preserved while cross-user probing is blocked.

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND _user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_id = auth.uid()
        AND role = _role
    );
$$;

CREATE OR REPLACE FUNCTION public.current_daily_limit(_user uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR _user IS DISTINCT FROM auth.uid() THEN NULL
    ELSE COALESCE(
      (
        SELECT max(p.daily_conversation_limit)
        FROM public.subscriptions s
        JOIN public.subscription_plans p
          ON p.plan_code = s.plan_code
         AND p.duration_months = s.duration_months
        WHERE s.user_id = auth.uid()
          AND s.status = 'active'
          AND s.expires_at > now()
      ),
      (
        SELECT daily_conversation_limit
        FROM public.subscription_plans
        WHERE plan_code = 'free'
        LIMIT 1
      ),
      20
    )
  END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.current_daily_limit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_daily_limit(uuid) TO authenticated;
