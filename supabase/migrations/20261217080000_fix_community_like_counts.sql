drop function if exists public.bersa_community_feed_posts();

create function public.bersa_community_feed_posts()
returns table (
  id uuid,
  author_name text,
  author_avatar text,
  author_subtitle text,
  content text,
  category text,
  media_url text,
  video_url text,
  media_type text,
  created_at timestamptz,
  likes_count bigint,
  is_owner boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.author_name,
    p.author_avatar,
    p.author_subtitle,
    p.content,
    p.category,
    p.media_url,
    p.video_url,
    p.media_type,
    p.created_at,
    coalesce(l.likes_count, 0)::bigint,
    (p.user_id = auth.uid()) as is_owner
  from public.community_posts p
  left join (
    select post_id, count(*)::bigint as likes_count
    from public.community_post_likes
    group by post_id
  ) l on l.post_id = p.id
  where auth.uid() is not null
  order by p.created_at desc
  limit 20;
$$;

revoke all on function public.bersa_community_feed_posts() from public, anon;
grant execute on function public.bersa_community_feed_posts() to authenticated;
