-- Routo: driver ledger and weekly payouts (rule 9).
-- The ledger is the driver's running balance with the platform. It is
-- append-only: a mistake is corrected with a new adjustment entry, never an edit.

create type public.ledger_entry_type as enum (
  'trip_fare',       -- + fare (GST excluded) for a completed seat
  'commission',      -- - platform commission on that fare
  'refund_reversal', -- - fare taken back because the passenger was refunded
  'adjustment',      -- +/- manual correction by an admin, with a note
  'payout'           -- - money sent to the driver
);

create table public.ledger_entries (
  id bigint generated always as identity primary key,
  driver_id uuid not null references public.drivers (user_id) on delete restrict,
  entry_type public.ledger_entry_type not null,
  amount_paise integer not null,
  trip_id uuid references public.trips (id) on delete restrict,
  booking_leg_id uuid references public.booking_legs (id) on delete restrict,
  booking_seat_id uuid references public.booking_seats (id) on delete restrict,
  note text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint ledger_entries_sign_matches_type check (
    (entry_type = 'trip_fare' and amount_paise > 0)
    or (entry_type in ('commission', 'refund_reversal', 'payout') and amount_paise < 0)
    or (entry_type = 'adjustment' and amount_paise <> 0)
  ),
  constraint ledger_entries_adjustment_needs_note check (entry_type <> 'adjustment' or note is not null)
);

create index ledger_entries_driver_idx on public.ledger_entries (driver_id, created_at);
create index ledger_entries_trip_idx on public.ledger_entries (trip_id);

create trigger ledger_entries_append_only
  before update or delete on public.ledger_entries
  for each row execute function private.forbid_change();

create type public.payout_status as enum ('pending', 'paid', 'failed', 'cancelled');

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers (user_id) on delete restrict,
  -- Monday to Sunday, India time.
  period_start date not null,
  period_end date not null,
  amount_paise integer not null check (amount_paise > 0),
  status public.payout_status not null default 'pending',
  -- Which payout provider sent it. The MVP has one: a manual bank transfer.
  method text not null default 'manual_bank_transfer',
  -- The bank's reference (UTR) for the transfer.
  bank_reference text,
  paid_at timestamptz,
  paid_by uuid references public.profiles (id),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payouts_period_order check (period_end >= period_start),
  constraint payouts_one_per_driver_period unique (driver_id, period_start, period_end),
  constraint payouts_paid_has_reference
    check (status <> 'paid' or (bank_reference is not null and paid_at is not null))
);

create trigger payouts_set_updated_at
  before update on public.payouts
  for each row execute function private.set_updated_at();

-- Which ledger entries a payout settles. An entry can be settled only once.
create table public.payout_items (
  payout_id uuid not null references public.payouts (id) on delete cascade,
  ledger_entry_id bigint not null references public.ledger_entries (id) on delete restrict,
  primary key (payout_id, ledger_entry_id),
  constraint payout_items_entry_settled_once unique (ledger_entry_id)
);
