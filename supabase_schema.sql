-- Run this in Supabase SQL Editor
create table if not exists public.family_docs (
  id text primary key,
  family_id text not null default 'main_family',
  collection text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at bigint not null default 0
);

create index if not exists idx_family_docs_family_id on public.family_docs (family_id);

alter table public.family_docs enable row level security;

drop policy if exists "family_docs_all_access" on public.family_docs;
create policy "family_docs_all_access"
  on public.family_docs
  for all
  using (true)
  with check (true);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'family_docs'
  ) then
    alter publication supabase_realtime add table public.family_docs;
  end if;
end $$;
