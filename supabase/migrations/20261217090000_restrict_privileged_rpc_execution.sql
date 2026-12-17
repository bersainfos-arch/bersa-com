-- Restrict privileged SECURITY DEFINER functions to the roles that need them.
-- Trigger/event-trigger functions are not public RPC endpoints.
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
revoke execute on function public.validate_book_order() from public, anon, authenticated;

-- These functions are used by signed-in application flows and enforce their own
-- auth.uid()/role checks; remove anonymous execution while preserving members.
revoke execute on function public.bersa_admin_stats() from public, anon;
grant execute on function public.bersa_admin_stats() to authenticated;

revoke execute on function public.can_access_book(uuid) from public, anon;
grant execute on function public.can_access_book(uuid) to authenticated;

revoke execute on function public.can_access_course(uuid) from public, anon;
grant execute on function public.can_access_course(uuid) to authenticated;

revoke execute on function public.current_daily_limit(uuid) from public, anon;
grant execute on function public.current_daily_limit(uuid) to authenticated;

revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;

revoke execute on function public.search_bersa_knowledge(text) from public, anon;
grant execute on function public.search_bersa_knowledge(text) to authenticated;
