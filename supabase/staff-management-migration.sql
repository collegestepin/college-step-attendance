-- College Step staff management migration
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

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and role='admin' and is_active=true); $$;

drop policy if exists "Managers manage profiles" on public.profiles;
create policy "Managers and admins manage profiles" on public.profiles
for all to authenticated
using (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('manager','admin'))
)
with check (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('manager','admin'))
);

drop policy if exists "Managers full attendance access" on public.attendance;
create policy "Managers and admins full attendance access" on public.attendance
for all to authenticated
using (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('manager','admin'))
)
with check (
  exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('manager','admin'))
);
