-- College Step: monthly paid menstrual-relaxation leave
-- Apply after leave-management-migration.sql.
-- Eligibility is administered confidentially by HR/management; this migration
-- deliberately does not add a gender or medical-information field to profiles.

alter table public.leave_requests
  drop constraint if exists leave_requests_leave_type_check;

alter table public.leave_requests
  add constraint leave_requests_leave_type_check
  check (leave_type in ('casual','sick','personal','other','menstrual'));

alter table public.leave_requests
  add column if not exists is_paid boolean not null default true;

-- Menstrual-relaxation leave is exactly one calendar day and paid.
alter table public.leave_requests
  drop constraint if exists menstrual_leave_one_day_check;

alter table public.leave_requests
  add constraint menstrual_leave_one_day_check
  check (
    leave_type <> 'menstrual'
    or (start_date = end_date and is_paid = true)
  );

-- One non-cancelled menstrual-relaxation leave per employee per calendar month.
-- A cancelled request does not consume the monthly allowance.
create unique index if not exists one_menstrual_leave_per_employee_month
  on public.leave_requests (
    employee_id,
    (date_trunc('month', start_date::timestamp)::date)
  )
  where leave_type = 'menstrual' and status <> 'cancelled';

comment on column public.leave_requests.is_paid is
  'Whether the approved leave is paid; menstrual-relaxation leave must be paid.';

-- Do not add gender, diagnosis, symptoms, or medical-document fields.
-- Employees submit only the leave date; managers see the request for approval.
