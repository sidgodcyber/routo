-- Routo: foundation.
-- Identity, roles, platform settings and the audit trail.
-- Conventions used in every migration:
--   * money is integer paise (1 rupee = 100 paise); rates are basis points (1% = 100 bps)
--   * timestamps are timestamptz
--   * helper functions live in the `private` schema, which the API does not expose

create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;

-- New tables and functions are not handed to API roles automatically.
-- Every table gets explicit grants and policies in the RLS migration.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- Postgres also lets PUBLIC execute every new function, and that default cannot be
-- removed per schema. Each RPC added to `public` must therefore say
-- `revoke execute ... from public` and grant to the roles that may call it.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- True when the statement comes straight from an app client through the API.
-- Inside a SECURITY DEFINER function (our trusted RPCs) current_user is the
-- function owner, so this is false there. It must stay SECURITY INVOKER and
-- must only be called from SECURITY INVOKER trigger functions.
create function private.is_client()
returns boolean
language sql
stable
as $$
  select current_user in ('authenticated', 'anon');
$$;

-- ---------------------------------------------------------------------------
-- Profiles and roles
-- ---------------------------------------------------------------------------

create type public.user_role as enum ('passenger', 'driver', 'admin');
create type public.gender as enum ('female', 'male', 'other', 'undisclosed');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  phone text unique,
  full_name text check (char_length(btrim(full_name)) between 1 and 80),
  gender public.gender,
  photo_path text,
  emergency_contact_name text,
  emergency_contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Roles sit in their own table. Clients can read their own roles and nothing else,
-- so a user can never promote themselves by editing their profile.
create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.user_role not null,
  granted_at timestamptz not null default now(),
  granted_by uuid references public.profiles (id),
  primary key (user_id, role)
);

create function private.has_role(p_role public.user_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid())
      and role = p_role
  );
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin'::public.user_role);
$$;

-- Every new auth user gets a profile and the passenger role.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, phone)
  values (new.id, nullif(new.phone, ''))
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'passenger')
  on conflict do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- The phone number belongs to auth; clients cannot rewrite it on the profile.
create function private.profiles_client_guard()
returns trigger
language plpgsql
as $$
begin
  if private.is_client() and not private.is_admin() then
    new.id := old.id;
    new.phone := old.phone;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create trigger profiles_10_client_guard
  before update on public.profiles
  for each row execute function private.profiles_client_guard();

-- ---------------------------------------------------------------------------
-- Platform settings: one typed row. The limits are CHECK constraints, so no
-- admin screen or script can set a value outside them.
-- ---------------------------------------------------------------------------

create table public.platform_settings (
  id boolean primary key default true,
  -- Rule 9: commission default 12%, hard maximum 20%.
  commission_bps integer not null default 1200,
  -- GST included in the listed seat price. Confirm the rate with a CA.
  gst_rate_bps integer not null default 500,
  -- Rule 5: how long a seat hold lasts while the passenger pays.
  seat_hold_minutes integer not null default 8,
  -- Rule 4: bookings close this long before departure so the manifest is final.
  booking_cutoff_minutes integer not null default 60,
  -- Rule 8: cancelling earlier than this before departure is free.
  cancellation_window_hours integer not null default 24,
  -- Rule 8: fee inside the window, per seat: 10% of the seat price, capped at Rs 100.
  cancellation_fee_bps integer not null default 1000,
  cancellation_fee_cap_paise integer not null default 10000,
  -- No refund once bookings have closed, or for a no-show, unless this is true.
  refund_after_booking_close boolean not null default false,
  -- Complaints must get a response within this many hours.
  complaint_response_hours integer not null default 48,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id),

  constraint platform_settings_single_row check (id),
  constraint platform_settings_commission_max_20pct check (commission_bps between 0 and 2000),
  constraint platform_settings_gst_range check (gst_rate_bps between 0 and 2800),
  constraint platform_settings_hold_range check (seat_hold_minutes between 1 and 30),
  constraint platform_settings_cutoff_range check (booking_cutoff_minutes between 0 and 1440),
  constraint platform_settings_cancel_window_range check (cancellation_window_hours between 0 and 720),
  constraint platform_settings_cancel_fee_range check (cancellation_fee_bps between 0 and 10000),
  constraint platform_settings_cancel_cap_range check (cancellation_fee_cap_paise >= 0),
  constraint platform_settings_complaint_hours_range check (complaint_response_hours between 1 and 720)
);

insert into public.platform_settings (id) values (true);

create table public.settings_history (
  id bigint generated always as identity primary key,
  old_values jsonb not null,
  new_values jsonb not null,
  changed_by uuid references public.profiles (id),
  changed_at timestamptz not null default now()
);

create function private.platform_settings_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);

  insert into public.settings_history (old_values, new_values, changed_by)
  values (to_jsonb(old), to_jsonb(new), new.updated_by);

  return new;
end;
$$;

create trigger platform_settings_track
  before update on public.platform_settings
  for each row execute function private.platform_settings_track();

-- ---------------------------------------------------------------------------
-- Audit log of admin actions. Append-only.
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_entity_idx on public.audit_log (entity, entity_id);

create function private.forbid_change()
returns trigger
language plpgsql
as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger audit_log_append_only
  before update or delete on public.audit_log
  for each row execute function private.forbid_change();

create trigger settings_history_append_only
  before update or delete on public.settings_history
  for each row execute function private.forbid_change();
