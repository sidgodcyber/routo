-- Routo: drivers, KYC documents, seat layouts and vehicles.
-- Rule 1: only commercial (yellow-plate) vehicles.
-- Safety: a driver cannot be approved without licence, police verification and
-- photo; a vehicle cannot be approved without RC, permit and insurance.

-- ---------------------------------------------------------------------------
-- Seat layouts
-- ---------------------------------------------------------------------------

create type public.seat_class as enum ('front', 'middle', 'third_row');

create table public.seat_layouts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]+$'),
  name text not null,
  -- Seats for passengers; the driver's seat is not counted.
  passenger_seat_count smallint not null check (passenger_seat_count between 1 and 30),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Individual seats exist only for layouts that can be sold seat by seat (six
-- passenger seats or fewer). Larger vehicles have no seat rows at all.
create table public.seat_layout_seats (
  layout_id uuid not null references public.seat_layouts (id) on delete cascade,
  seat_no smallint not null,
  -- Row number + position letter, left to right seen from above: 1A is the front passenger seat.
  seat_code text not null check (seat_code ~ '^[1-3][A-C]$'),
  seat_class public.seat_class not null,
  row_no smallint not null check (row_no between 1 and 3),
  col_no smallint not null check (col_no between 1 and 3),
  primary key (layout_id, seat_no),
  constraint seat_layout_seats_max_six check (seat_no between 1 and 6),
  constraint seat_layout_seats_code_key unique (layout_id, seat_code),
  constraint seat_layout_seats_position_key unique (layout_id, row_no, col_no)
);

create function private.seat_layout_seats_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count smallint;
begin
  select passenger_seat_count into v_count
  from public.seat_layouts
  where id = new.layout_id;

  if v_count > 6 then
    raise exception 'Layouts with more than 6 passenger seats are whole-vehicle only and have no individual seats'
      using errcode = 'check_violation';
  end if;

  if new.seat_no > v_count then
    raise exception 'Seat % does not exist in a %-seat layout', new.seat_no, v_count
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger seat_layout_seats_validate
  before insert or update on public.seat_layout_seats
  for each row execute function private.seat_layout_seats_validate();

-- Layouts are reference data the apps depend on, so they ship with the schema.
with layouts as (
  insert into public.seat_layouts (code, name, passenger_seat_count)
  values
    ('sedan_4', 'Sedan or hatchback, 4 passenger seats (1 front + 3 rear)', 4),
    ('suv_6_bench', 'SUV or MUV, 6 passenger seats (1 front + 3 middle + 2 third row)', 6),
    ('suv_6_captain', 'SUV or MUV, 6 passenger seats (1 front + 2 captain + 3 third row)', 6),
    ('tempo_12', 'Tempo traveller, 12 passenger seats (whole vehicle only)', 12)
  returning id, code
)
insert into public.seat_layout_seats (layout_id, seat_no, seat_code, seat_class, row_no, col_no)
select l.id, s.seat_no, s.seat_code, s.seat_class::public.seat_class, s.row_no, s.col_no
from layouts l
join (
  values
    ('sedan_4', 1, '1A', 'front', 1, 1),
    ('sedan_4', 2, '2A', 'middle', 2, 1),
    ('sedan_4', 3, '2B', 'middle', 2, 2),
    ('sedan_4', 4, '2C', 'middle', 2, 3),

    ('suv_6_bench', 1, '1A', 'front', 1, 1),
    ('suv_6_bench', 2, '2A', 'middle', 2, 1),
    ('suv_6_bench', 3, '2B', 'middle', 2, 2),
    ('suv_6_bench', 4, '2C', 'middle', 2, 3),
    ('suv_6_bench', 5, '3A', 'third_row', 3, 1),
    ('suv_6_bench', 6, '3C', 'third_row', 3, 3),

    ('suv_6_captain', 1, '1A', 'front', 1, 1),
    ('suv_6_captain', 2, '2A', 'middle', 2, 1),
    ('suv_6_captain', 3, '2C', 'middle', 2, 3),
    ('suv_6_captain', 4, '3A', 'third_row', 3, 1),
    ('suv_6_captain', 5, '3B', 'third_row', 3, 2),
    ('suv_6_captain', 6, '3C', 'third_row', 3, 3)
) as s (code, seat_no, seat_code, seat_class, row_no, col_no) on s.code = l.code;

-- ---------------------------------------------------------------------------
-- Drivers
-- ---------------------------------------------------------------------------

create type public.kyc_status as enum ('draft', 'submitted', 'approved', 'rejected', 'suspended');

-- Holds only what passengers may see about an approved driver, plus KYC state.
-- Documents and bank details are in their own tables with tighter access.
create table public.drivers (
  user_id uuid primary key references public.profiles (id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  photo_path text,
  kyc_status public.kyc_status not null default 'draft',
  kyc_submitted_at timestamptz,
  kyc_reviewed_at timestamptz,
  kyc_reviewed_by uuid references public.profiles (id),
  kyc_rejection_reason text,
  rating_avg numeric(3, 2) check (rating_avg between 1 and 5),
  rating_count integer not null default 0 check (rating_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint drivers_rejection_needs_reason
    check (kyc_status <> 'rejected' or kyc_rejection_reason is not null)
);

create trigger drivers_set_updated_at
  before update on public.drivers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Vehicles
-- ---------------------------------------------------------------------------

create type public.plate_type as enum ('commercial', 'private');
create type public.vehicle_status as enum ('pending', 'approved', 'rejected', 'suspended');

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers (user_id) on delete restrict,
  -- Stored without spaces or dashes, upper case: UK04TA1234.
  registration_number text not null unique check (registration_number ~ '^[A-Z0-9]{6,11}$'),
  plate_type public.plate_type not null default 'commercial',
  make text not null,
  model text not null,
  color text,
  year smallint check (year between 2000 and 2100),
  layout_id uuid not null references public.seat_layouts (id) on delete restrict,
  permit_type text,
  has_ac boolean not null default true,
  luggage_note text,
  status public.vehicle_status not null default 'pending',
  review_note text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Rule 1: yellow-plate vehicles only. A private plate cannot be stored.
  constraint vehicles_commercial_only check (plate_type = 'commercial'),
  constraint vehicles_rejection_needs_note check (status <> 'rejected' or review_note is not null),
  -- Lets other tables prove "this vehicle belongs to this driver" with a foreign key.
  constraint vehicles_id_driver_key unique (id, driver_id)
);

create index vehicles_driver_idx on public.vehicles (driver_id);

create trigger vehicles_set_updated_at
  before update on public.vehicles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- KYC documents
-- ---------------------------------------------------------------------------

create type public.kyc_doc_type as enum (
  'driving_licence', 'police_verification', 'photo', -- about the driver
  'vehicle_rc', 'permit', 'insurance'                -- about one vehicle
);
create type public.review_status as enum ('pending', 'approved', 'rejected');

create table public.driver_documents (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers (user_id) on delete cascade,
  vehicle_id uuid,
  doc_type public.kyc_doc_type not null,
  storage_path text not null,
  doc_number text,
  expires_on date,
  status public.review_status not null default 'pending',
  review_note text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint driver_documents_vehicle_matches_type
    check ((doc_type in ('vehicle_rc', 'permit', 'insurance')) = (vehicle_id is not null)),
  constraint driver_documents_rejection_needs_note
    check (status <> 'rejected' or review_note is not null),
  constraint driver_documents_vehicle_fkey
    foreign key (vehicle_id, driver_id) references public.vehicles (id, driver_id) on delete cascade
);

create index driver_documents_driver_idx on public.driver_documents (driver_id);
create index driver_documents_vehicle_idx on public.driver_documents (vehicle_id);

-- Which required documents are not approved, or expire before p_on_date.
-- Pass p_vehicle_id = null to check only the driver's own documents, or
-- p_driver_docs = false to check only the vehicle's.
create function private.missing_kyc_docs(
  p_driver_id uuid,
  p_vehicle_id uuid,
  p_on_date date,
  p_driver_docs boolean default true
)
returns public.kyc_doc_type[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(required.doc_type order by required.doc_type), '{}')
  from (
    select t.doc_type, null::uuid as vehicle_id
    from unnest(array['driving_licence', 'police_verification', 'photo']::public.kyc_doc_type[]) as t (doc_type)
    where p_driver_docs
    union all
    select t.doc_type, p_vehicle_id
    from unnest(array['vehicle_rc', 'permit', 'insurance']::public.kyc_doc_type[]) as t (doc_type)
    where p_vehicle_id is not null
  ) as required
  where not exists (
    select 1
    from public.driver_documents d
    where d.driver_id = p_driver_id
      and d.doc_type = required.doc_type
      and d.vehicle_id is not distinct from required.vehicle_id
      and d.status = 'approved'
      and (d.expires_on is null or d.expires_on >= p_on_date)
  );
$$;

-- ---------------------------------------------------------------------------
-- Guards: what an app client may change, and what approval requires.
-- "Guard" triggers are SECURITY INVOKER so they can tell a client from a
-- trusted caller. "Validate" triggers are SECURITY DEFINER so they can read
-- whatever they need regardless of the caller's row access.
-- ---------------------------------------------------------------------------

create function private.drivers_client_guard()
returns trigger
language plpgsql
as $$
begin
  if not private.is_client() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.kyc_status := 'draft';
    new.kyc_submitted_at := null;
    new.kyc_reviewed_at := null;
    new.kyc_reviewed_by := null;
    new.kyc_rejection_reason := null;
    new.rating_avg := null;
    new.rating_count := 0;
    return new;
  end if;

  if new.user_id <> old.user_id then
    raise exception 'A driver record cannot be moved to another user' using errcode = '42501';
  end if;

  if new.kyc_status is distinct from old.kyc_status then
    if not (old.kyc_status in ('draft', 'rejected') and new.kyc_status = 'submitted') then
      raise exception 'Only an admin can change KYC status from % to %', old.kyc_status, new.kyc_status
        using errcode = '42501';
    end if;
    new.kyc_submitted_at := now();
  else
    new.kyc_submitted_at := old.kyc_submitted_at;
  end if;

  new.kyc_reviewed_at := old.kyc_reviewed_at;
  new.kyc_reviewed_by := old.kyc_reviewed_by;
  new.kyc_rejection_reason := old.kyc_rejection_reason;
  new.rating_avg := old.rating_avg;
  new.rating_count := old.rating_count;
  return new;
end;
$$;

create trigger drivers_10_client_guard
  before insert or update on public.drivers
  for each row execute function private.drivers_client_guard();

create function private.drivers_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing public.kyc_doc_type[];
begin
  if tg_op = 'INSERT' and new.kyc_status = 'draft' then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.kyc_status is not distinct from old.kyc_status then
    return new;
  end if;

  if new.kyc_status = 'approved' then
    v_missing := private.missing_kyc_docs(new.user_id, null, current_date);
    if cardinality(v_missing) > 0 then
      raise exception 'Driver cannot be approved; documents missing, unapproved or expired: %', v_missing
        using errcode = 'check_violation';
    end if;
  end if;

  if new.kyc_status in ('approved', 'rejected', 'suspended') then
    new.kyc_reviewed_at := now();
    new.kyc_reviewed_by := coalesce((select auth.uid()), new.kyc_reviewed_by);
  end if;

  if new.kyc_status <> 'rejected' then
    new.kyc_rejection_reason := null;
  end if;

  return new;
end;
$$;

create trigger drivers_20_validate
  before insert or update on public.drivers
  for each row execute function private.drivers_validate();

-- Starting KYC makes the user a driver. What they can do stays gated by kyc_status.
create function private.drivers_grant_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_roles (user_id, role)
  values (new.user_id, 'driver')
  on conflict do nothing;
  return new;
end;
$$;

create trigger drivers_30_grant_role
  after insert on public.drivers
  for each row execute function private.drivers_grant_role();

create function private.vehicles_client_guard()
returns trigger
language plpgsql
as $$
begin
  if not private.is_client() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    return new;
  end if;

  if new.driver_id <> old.driver_id then
    raise exception 'A vehicle cannot be moved to another driver' using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    raise exception 'Only an admin can change a vehicle''s status' using errcode = '42501';
  end if;

  new.review_note := old.review_note;
  new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at;

  -- Changing what was reviewed sends the vehicle back for review.
  if (new.registration_number, new.plate_type, new.layout_id)
     is distinct from (old.registration_number, old.plate_type, old.layout_id) then
    new.status := 'pending';
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
  end if;

  return new;
end;
$$;

create trigger vehicles_10_client_guard
  before insert or update on public.vehicles
  for each row execute function private.vehicles_client_guard();

create function private.vehicles_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing public.kyc_doc_type[];
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'approved' then
    v_missing := private.missing_kyc_docs(new.driver_id, new.id, current_date, false);
    if cardinality(v_missing) > 0 then
      raise exception 'Vehicle cannot be approved; documents missing, unapproved or expired: %', v_missing
        using errcode = 'check_violation';
    end if;
  end if;

  if new.status in ('approved', 'rejected', 'suspended') then
    new.reviewed_at := now();
    new.reviewed_by := coalesce((select auth.uid()), new.reviewed_by);
  end if;

  return new;
end;
$$;

create trigger vehicles_20_validate
  before insert or update on public.vehicles
  for each row execute function private.vehicles_validate();

create function private.driver_documents_client_guard()
returns trigger
language plpgsql
as $$
begin
  if not private.is_client() or private.is_admin() then
    return new;
  end if;

  -- Clients upload documents; only an admin reviews them.
  new.status := 'pending';
  new.review_note := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

create trigger driver_documents_10_client_guard
  before insert on public.driver_documents
  for each row execute function private.driver_documents_client_guard();

create function private.driver_documents_stamp_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    new.reviewed_at := now();
    new.reviewed_by := coalesce((select auth.uid()), new.reviewed_by);
  end if;
  return new;
end;
$$;

create trigger driver_documents_20_stamp_review
  before update on public.driver_documents
  for each row execute function private.driver_documents_stamp_review();

-- ---------------------------------------------------------------------------
-- Payout bank details (rule 9). Visible to the driver and admins only.
-- ---------------------------------------------------------------------------

create table public.driver_payout_accounts (
  driver_id uuid primary key references public.drivers (user_id) on delete cascade,
  account_holder_name text not null,
  bank_account_number text,
  ifsc text check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  upi_vpa text check (upi_vpa ~ '^[A-Za-z0-9._-]{2,}@[A-Za-z0-9]{2,}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint driver_payout_accounts_account_and_ifsc_together
    check ((bank_account_number is null) = (ifsc is null)),
  constraint driver_payout_accounts_has_destination
    check (bank_account_number is not null or upi_vpa is not null)
);

create trigger driver_payout_accounts_set_updated_at
  before update on public.driver_payout_accounts
  for each row execute function private.set_updated_at();
