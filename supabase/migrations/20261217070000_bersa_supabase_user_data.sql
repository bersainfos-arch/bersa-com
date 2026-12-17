-- BERSA: private, per-account Supabase persistence.
-- This migration records the schema already applied to the active BERSA Supabase project.
-- User-owned rows are protected by auth.uid() RLS; no service-role key is required by the app.

alter table public.profiles
  add column if not exists gender text;

alter table public.community_posts
  add column if not exists author_subtitle text,
  add column if not exists author_avatar text,
  add column if not exists category text not null default 'discussion',
  add column if not exists media_type text,
  add column if not exists video_url text;

alter table public.community_post_comments
  add column if not exists author_name text,
  add column if not exists comment_text text;

-- Every Auth signup gets a matching profile. Phone-only registrations keep
-- their synthetic login email out of the public profile email field.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first_name text;
  v_last_name text;
  v_phone text;
  v_contact_email text;
  v_gender text;
  v_birth_date date;
begin
  v_first_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'given_name'), ''),
    split_part(coalesce(new.email, 'Utilisateur'), '@', 1)
  );
  v_last_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'last_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'family_name'), ''),
    ''
  );
  v_phone := nullif(trim(new.raw_user_meta_data ->> 'phone_private'), '');
  v_contact_email := case
    when left(coalesce(new.email, ''), 4) = 'tel_'
      and right(coalesce(new.email, ''), 9) = '@bersa.cd' then null
    else new.email
  end;
  v_gender := nullif(trim(new.raw_user_meta_data ->> 'gender'), '');

  begin
    v_birth_date := nullif(trim(new.raw_user_meta_data ->> 'birth_date'), '')::date;
  exception when others then
    v_birth_date := null;
  end;

  insert into public.profiles
    (id, first_name, last_name, phone, email, gender, birth_date)
  values
    (new.id, v_first_name, v_last_name, v_phone, v_contact_email, v_gender, v_birth_date)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_auth_user();

insert into public.profiles (id, first_name, last_name, phone, email, gender)
select
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'first_name'), ''), split_part(coalesce(u.email, 'Utilisateur'), '@', 1)),
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'last_name'), ''), ''),
  nullif(trim(u.raw_user_meta_data ->> 'phone_private'), ''),
  case
    when left(coalesce(u.email, ''), 4) = 'tel_' and right(coalesce(u.email, ''), 9) = '@bersa.cd' then null
    else u.email
  end,
  nullif(trim(u.raw_user_meta_data ->> 'gender'), '')
from auth.users u
on conflict (id) do nothing;

-- Private AI conversation history, including soft deletion and revision checks.
create table if not exists public.bersa_ai_conversations (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,128}$'),
  title text not null default '' check (char_length(title) <= 300),
  payload jsonb not null,
  revision integer not null default 1 check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id),
  constraint bersa_ai_conversations_payload_size check (octet_length(payload::text) <= 262144)
);
create index if not exists bersa_ai_conversations_owner_updated_idx
  on public.bersa_ai_conversations (user_id, updated_at desc, id desc);
create index if not exists bersa_ai_conversations_owner_trash_idx
  on public.bersa_ai_conversations (user_id, deleted_at, updated_at desc, id desc);
alter table public.bersa_ai_conversations enable row level security;
drop policy if exists "Users can read their own BERSA AI conversations" on public.bersa_ai_conversations;
create policy "Users can read their own BERSA AI conversations" on public.bersa_ai_conversations
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can create their own BERSA AI conversations" on public.bersa_ai_conversations;
create policy "Users can create their own BERSA AI conversations" on public.bersa_ai_conversations
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users can update their own BERSA AI conversations" on public.bersa_ai_conversations;
create policy "Users can update their own BERSA AI conversations" on public.bersa_ai_conversations
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Users can delete their own BERSA AI conversations" on public.bersa_ai_conversations;
create policy "Users can delete their own BERSA AI conversations" on public.bersa_ai_conversations
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.bersa_ai_conversations to authenticated;

-- Private AI memories.
create table if not exists public.user_ai_memories (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 128),
  title text not null check (char_length(title) between 1 and 180),
  content text not null check (char_length(content) between 1 and 180000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id)
);
create index if not exists user_ai_memories_owner_updated_idx
  on public.user_ai_memories (user_id, updated_at desc, id);
alter table public.user_ai_memories enable row level security;
drop policy if exists "Users can read their own AI memories" on public.user_ai_memories;
create policy "Users can read their own AI memories" on public.user_ai_memories
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can create their own AI memories" on public.user_ai_memories;
create policy "Users can create their own AI memories" on public.user_ai_memories
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users can update their own AI memories" on public.user_ai_memories;
create policy "Users can update their own AI memories" on public.user_ai_memories
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Users can delete their own AI memories" on public.user_ai_memories;
create policy "Users can delete their own AI memories" on public.user_ai_memories
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.user_ai_memories to authenticated;

-- Private imported document text and web research sources.
create table if not exists public.user_ai_knowledge (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 128),
  kind text not null check (kind in ('document', 'source')),
  title text not null check (char_length(title) between 1 and 180),
  content text not null check (char_length(content) between 1 and 180000),
  mime_type text not null default 'text/plain' check (char_length(mime_type) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id)
);
create index if not exists user_ai_knowledge_owner_kind_updated_idx
  on public.user_ai_knowledge (user_id, kind, updated_at desc, id);
alter table public.user_ai_knowledge enable row level security;
drop policy if exists "Users can read their own AI knowledge" on public.user_ai_knowledge;
create policy "Users can read their own AI knowledge" on public.user_ai_knowledge
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can create their own AI knowledge" on public.user_ai_knowledge;
create policy "Users can create their own AI knowledge" on public.user_ai_knowledge
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users can update their own AI knowledge" on public.user_ai_knowledge;
create policy "Users can update their own AI knowledge" on public.user_ai_knowledge
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Users can delete their own AI knowledge" on public.user_ai_knowledge;
create policy "Users can delete their own AI knowledge" on public.user_ai_knowledge
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.user_ai_knowledge to authenticated;

-- Private bookmarks.
create table if not exists public.user_favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('community_post', 'book', 'course')),
  item_id text not null check (char_length(item_id) between 1 and 128),
  created_at timestamptz not null default now(),
  primary key (user_id, item_type, item_id)
);
create index if not exists user_favorites_owner_created_idx
  on public.user_favorites (user_id, created_at desc);
alter table public.user_favorites enable row level security;
drop policy if exists "Users can read their own favorites" on public.user_favorites;
create policy "Users can read their own favorites" on public.user_favorites
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can save their own favorites" on public.user_favorites;
create policy "Users can save their own favorites" on public.user_favorites
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users can remove their own favorites" on public.user_favorites;
create policy "Users can remove their own favorites" on public.user_favorites
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.user_favorites to authenticated;

-- Likes and comments on book/course resource cards.
create table if not exists public.user_resource_likes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  resource_type text not null check (resource_type in ('book', 'course')),
  resource_id text not null check (char_length(resource_id) between 1 and 128),
  created_at timestamptz not null default now(),
  primary key (user_id, resource_type, resource_id)
);
create index if not exists user_resource_likes_resource_idx
  on public.user_resource_likes (resource_type, resource_id);
create table if not exists public.user_resource_comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  resource_type text not null check (resource_type in ('book', 'course')),
  resource_id text not null check (char_length(resource_id) between 1 and 128),
  author_name text not null check (char_length(author_name) between 1 and 120),
  comment_text text not null check (char_length(comment_text) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists user_resource_comments_resource_idx
  on public.user_resource_comments (resource_type, resource_id, created_at);
alter table public.user_resource_likes enable row level security;
alter table public.user_resource_comments enable row level security;
drop policy if exists "Users can read their own resource likes" on public.user_resource_likes;
create policy "Users can read their own resource likes" on public.user_resource_likes
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can create their own resource likes" on public.user_resource_likes;
create policy "Users can create their own resource likes" on public.user_resource_likes
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users can remove their own resource likes" on public.user_resource_likes;
create policy "Users can remove their own resource likes" on public.user_resource_likes
  for delete to authenticated using (user_id = auth.uid());
drop policy if exists "Users can read their own resource comments" on public.user_resource_comments;
create policy "Users can read their own resource comments" on public.user_resource_comments
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can create their own resource comments" on public.user_resource_comments;
create policy "Users can create their own resource comments" on public.user_resource_comments
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Users can delete their own resource comments" on public.user_resource_comments;
create policy "Users can delete their own resource comments" on public.user_resource_comments
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.user_resource_likes to authenticated;
grant select, insert, delete on public.user_resource_comments to authenticated;

-- Public community feed exposes only display fields and aggregate counts,
-- never other members' user IDs or like identities.
create or replace function public.bersa_community_feed_posts()
returns table (
  id uuid, author_name text, author_avatar text, author_subtitle text,
  content text, category text, media_url text, video_url text,
  media_type text, created_at timestamptz, is_owner boolean
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.author_name, p.author_avatar, p.author_subtitle,
         p.content, p.category, p.media_url, p.video_url, p.media_type,
         p.created_at, (p.user_id = auth.uid()) as is_owner
  from public.community_posts p
  where auth.uid() is not null
  order by p.created_at desc
  limit 20;
$$;

create or replace function public.bersa_community_feed_comments()
returns table (id uuid, post_id uuid, author_name text, comment_text text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.post_id, c.author_name, c.comment_text, c.created_at
  from public.community_post_comments c
  inner join public.community_posts p on p.id = c.post_id
  where auth.uid() is not null
  order by c.created_at asc
  limit 500;
$$;

create or replace function public.bersa_community_like_counts()
returns table (post_id uuid, likes_count bigint)
language sql stable security definer set search_path = ''
as $$
  select l.post_id, count(*)::bigint
  from public.community_post_likes l
  inner join public.community_posts p on p.id = l.post_id
  where auth.uid() is not null
  group by l.post_id;
$$;

create or replace function public.bersa_resource_comments()
returns table (id uuid, resource_type text, resource_id text, author_name text, comment_text text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.resource_type, c.resource_id, c.author_name, c.comment_text, c.created_at
  from public.user_resource_comments c
  where auth.uid() is not null
  order by c.created_at desc
  limit 500;
$$;

create or replace function public.bersa_resource_like_counts()
returns table (resource_type text, resource_id text, likes_count bigint)
language sql stable security definer set search_path = ''
as $$
  select l.resource_type, l.resource_id, count(*)::bigint
  from public.user_resource_likes l
  where auth.uid() is not null
  group by l.resource_type, l.resource_id;
$$;

create or replace function public.bersa_is_community_post_media(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.community_posts p
      where p.media_url = object_name or p.video_url = object_name
    );
$$;

revoke all on function public.bersa_community_feed_posts() from public, anon;
revoke all on function public.bersa_community_feed_comments() from public, anon;
revoke all on function public.bersa_community_like_counts() from public, anon;
revoke all on function public.bersa_resource_comments() from public, anon;
revoke all on function public.bersa_resource_like_counts() from public, anon;
revoke all on function public.bersa_is_community_post_media(text) from public, anon;
grant execute on function public.bersa_community_feed_posts() to authenticated;
grant execute on function public.bersa_community_feed_comments() to authenticated;
grant execute on function public.bersa_community_like_counts() to authenticated;
grant execute on function public.bersa_resource_comments() to authenticated;
grant execute on function public.bersa_resource_like_counts() to authenticated;
grant execute on function public.bersa_is_community_post_media(text) to authenticated;

-- Private buckets; public community media is signed only for authenticated members.
insert into storage.buckets (id, name, public)
values
  ('books', 'books', false),
  ('community', 'community', false),
  ('bersa-ai-attachments', 'bersa-ai-attachments', false)
on conflict (id) do nothing;

drop policy if exists "community members can read media attached to feed posts" on storage.objects;
create policy "community members can read media attached to feed posts"
  on storage.objects for select to authenticated
  using (bucket_id = 'community' and public.bersa_is_community_post_media(name));

drop policy if exists "Users can read their own BERSA AI image attachments" on storage.objects;
create policy "Users can read their own BERSA AI image attachments"
  on storage.objects for select to authenticated
  using (bucket_id = 'bersa-ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users can upload their own BERSA AI image attachments" on storage.objects;
create policy "Users can upload their own BERSA AI image attachments"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'bersa-ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users can update their own BERSA AI image attachments" on storage.objects;
create policy "Users can update their own BERSA AI image attachments"
  on storage.objects for update to authenticated
  using (bucket_id = 'bersa-ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'bersa-ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users can delete their own BERSA AI image attachments" on storage.objects;
create policy "Users can delete their own BERSA AI image attachments"
  on storage.objects for delete to authenticated
  using (bucket_id = 'bersa-ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
