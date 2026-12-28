-- College Step staff management migration
-- Run once in Supabase SQL Editor. Uses SECURITY DEFINER helpers to avoid RLS recursion.
alter table public.profiles
  add column if not exists email text,
  add column if not exists phone text,
  add column if not exists designation text,
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('employee','manager','admin'));

create index if not exists profiles_active_name_idx on public.profiles (is_active, full_name);

create or replace function public.is_manager_or_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true and role in ('manager','admin')
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true and role = 'admin'
  );
$$;

drop policy if exists "Managers manage profiles" on public.profiles;
drop policy if exists "Managers and admins manage profiles" on public.profiles;
create policy "Managers and admins manage profiles" on public.profiles
for all to authenticated
using (public.is_manager_or_admin())
with check (public.is_manager_or_admin());

drop policy if exists "Managers full attendance access" on public.attendance;
drop policy if exists "Managers and admins full attendance access" on public.attendance;
create policy "Managers and admins full attendance access" on public.attendance
for all to authenticated
using (public.is_manager_or_admin())
with check (public.is_manager_or_admin());

-- Employee accounts are deactivated, not deleted, so attendance history remains.
