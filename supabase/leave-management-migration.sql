-- College Step leave management
-- Apply only after reviewing the existing profiles table and staff-management-migration.sql.
-- This migration creates new leave tables; it does not modify attendance records.

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete restrict,
  leave_type text not null check (leave_type in ('casual','sick','personal','other')),
  start_date date not null,
  end_date date not null,
  reason text not null check (length(trim(reason)) between 3 and 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  manager_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leave_dates_valid check (end_date >= start_date)
);

create index if not exists leave_requests_employee_created_idx
  on public.leave_requests (employee_id, created_at desc);
create index if not exists leave_requests_status_dates_idx
  on public.leave_requests (status, start_date, end_date);

create table if not exists public.leave_request_audit (
  id bigint generated always as identity primary key,
  leave_request_id uuid not null references public.leave_requests(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete set null,
  old_status text,
  new_status text not null,
  manager_note text,
  changed_at timestamptz not null default now()
);

create index if not exists leave_request_audit_request_idx
  on public.leave_request_audit (leave_request_id, changed_at desc);

alter table public.leave_requests enable row level security;
alter table public.leave_request_audit enable row level security;

drop policy if exists "Employees read own leave requests" on public.leave_requests;
create policy "Employees read own leave requests"
  on public.leave_requests for select to authenticated
  using (employee_id = auth.uid());

drop policy if exists "Managers read all leave requests" on public.leave_requests;
create policy "Managers read all leave requests"
  on public.leave_requests for select to authenticated
  using (public.is_manager_or_admin());

drop policy if exists "Employees submit own leave requests" on public.leave_requests;
create policy "Employees submit own leave requests"
  on public.leave_requests for insert to authenticated
  with check (
    employee_id = auth.uid()
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
  );

drop policy if exists "Managers review leave requests" on public.leave_requests;
create policy "Managers review leave requests"
  on public.leave_requests for update to authenticated
  using (public.is_manager_or_admin())
  with check (
    public.is_manager_or_admin()
    and status in ('approved','rejected','cancelled','pending')
  );

drop policy if exists "Managers read leave audit" on public.leave_request_audit;
create policy "Managers read leave audit"
  on public.leave_request_audit for select to authenticated
  using (public.is_manager_or_admin());

create or replace function public.audit_leave_request_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from new.status then
    insert into public.leave_request_audit
      (leave_request_id, actor_id, old_status, new_status, manager_note)
    values
      (new.id, auth.uid(), old.status, new.status, new.manager_note);
  end if;
  new.updated_at := now();
  if new.status in ('approved','rejected') then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  elsif new.status = 'pending' then
    new.reviewed_by := null;
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists leave_request_status_audit on public.leave_requests;
create trigger leave_request_status_audit
  before update on public.leave_requests
  for each row execute function public.audit_leave_request_status();

grant select, insert, update on public.leave_requests to authenticated;
grant select on public.leave_request_audit to authenticated;

-- No DELETE policy is intentionally provided: preserve requests and audit history.
-- Manager review permissions rely on public.is_manager_or_admin() from
-- staff-management-migration.sql. Apply that migration first if not already applied.
