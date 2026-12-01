-- Routo: what staff need to see about payments (D67, D73). Admins only.

-- Accounts that keep holding seats without paying: at least
-- unpaid_holds_per_trip_limit unpaid holds in the last p_days days.
create function public.unpaid_hold_accounts(p_days integer default 7)
returns table (
  passenger_id uuid,
  full_name text,
  phone text,
  unpaid_holds integer,
  trips integer,
  last_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.passenger_id, p.full_name, p.phone, count(*)::integer, count(distinct l.trip_id)::integer,
         max(coalesce(b.cancelled_at, b.hold_expires_at))
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  join public.profiles p on p.id = b.passenger_id
  where (select private.is_admin())
    and b.created_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
    and (
      b.status = 'expired'
      or (b.status = 'pending_payment' and b.hold_expires_at <= now())
      or (b.status = 'cancelled' and b.cancel_reason = 'Released before payment')
    )
  group by b.passenger_id, p.full_name, p.phone
  having count(*) >= (select ps.unpaid_holds_per_trip_limit from public.platform_settings ps)
  order by count(*) desc, max(coalesce(b.cancelled_at, b.hold_expires_at)) desc
  limit 50;
$$;

-- Refunds Razorpay did not take, or has not finished after a day: staff send
-- or chase them (the passenger was told Routo would).
create function public.refunds_needing_attention()
returns table (
  refund_id uuid,
  booking_code text,
  passenger_name text,
  passenger_phone text,
  amount_paise integer,
  reason public.refund_reason,
  status public.refund_status,
  note text,
  provider_payment_id text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, b.code, p.full_name, p.phone, r.amount_paise, r.reason, r.status, r.note, pay.provider_payment_id, r.created_at
  from public.refunds r
  join public.bookings b on b.id = r.booking_id
  join public.payments pay on pay.id = r.payment_id
  join public.profiles p on p.id = b.passenger_id
  where (select private.is_admin())
    and (r.status = 'failed' or (r.status = 'pending' and r.created_at < now() - interval '1 day'))
  order by r.created_at
  limit 100;
$$;

revoke execute on function public.unpaid_hold_accounts(integer) from public, anon, authenticated;
revoke execute on function public.refunds_needing_attention() from public, anon, authenticated;
grant execute on function public.unpaid_hold_accounts(integer) to authenticated;
grant execute on function public.refunds_needing_attention() to authenticated;
