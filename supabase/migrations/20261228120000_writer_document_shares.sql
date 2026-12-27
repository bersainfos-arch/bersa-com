-- BERSA Writer: private, revocable document-share links.
create table if not exists public.writer_document_shares (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.user_docs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  permission text not null check (permission in ('read', 'edit')),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint writer_document_shares_expiry_check check (expires_at is null or expires_at > created_at)
);
create index if not exists writer_document_shares_document_owner_idx
  on public.writer_document_shares(document_id, owner_id, created_at desc);
alter table public.writer_document_shares enable row level security;
revoke all on public.writer_document_shares from anon, authenticated;
grant select, insert, update, delete on public.writer_document_shares to authenticated;
drop policy if exists "Writer share owners can read" on public.writer_document_shares;
create policy "Writer share owners can read" on public.writer_document_shares
  for select to authenticated using (owner_id = auth.uid());
drop policy if exists "Writer share owners can create" on public.writer_document_shares;
create policy "Writer share owners can create" on public.writer_document_shares
  for insert to authenticated with check (
    owner_id = auth.uid()
    and exists (select 1 from public.user_docs d where d.id = document_id and d.user_id = auth.uid())
  );
drop policy if exists "Writer share owners can update" on public.writer_document_shares;
create policy "Writer share owners can update" on public.writer_document_shares
  for update to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.user_docs d where d.id = document_id and d.user_id = auth.uid())
  );
drop policy if exists "Writer share owners can delete" on public.writer_document_shares;
create policy "Writer share owners can delete" on public.writer_document_shares
  for delete to authenticated using (owner_id = auth.uid());
