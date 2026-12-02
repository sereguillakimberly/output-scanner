create table if not exists public.teacher_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'denied', 'revoked')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

create index if not exists teacher_access_requests_status_requested_at_idx
  on public.teacher_access_requests (status, requested_at desc);

alter table public.teacher_access_requests enable row level security;

revoke all on table public.teacher_access_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.teacher_access_requests to service_role;
