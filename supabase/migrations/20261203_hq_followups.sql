-- Leads to follow up (Leads section in HQ). One row per lead Jordan has promised to come back to.
-- data: {name, contactId, phone, email, source, context, dueAt (ISO), done, doneAt, createdAt}
create table if not exists public.hq_followups (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hq_followups enable row level security;
drop policy if exists hq_followups_admin_all on public.hq_followups;
create policy hq_followups_admin_all on public.hq_followups
  for all to authenticated using (is_admin()) with check (is_admin());
