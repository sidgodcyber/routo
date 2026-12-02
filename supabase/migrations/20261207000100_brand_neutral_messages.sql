-- Doorway design pass (D89): the database's user-facing words without a brand.
--
-- The brand name is provisional (trademark pending) and lives in one file,
-- packages/shared/src/brand.json, which SQL cannot read. So these messages,
-- shown in the dashboard and in SOS texts, now say what they need without
-- naming the brand. Only the text changes: every function below is the same
-- as before, line for line, apart from the quoted words.


create or replace function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Only staff can do this.' using errcode = 'RT001';
  end if;
end;
$$;

create or replace function private.person_label(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.full_name), ''), u.email, 'Staff')
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = p_id;
$$;

create or replace function public.complaint_log(
  p_phone text,
  p_booking_code text,
  p_category public.complaint_category,
  p_description text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_person uuid;
  v_booking uuid;
  v_trip uuid;
  v_id uuid;
begin
  perform private.require_admin();
  select id into v_person from public.profiles where phone = private.normalize_phone(p_phone);
  if v_person is null then
    raise exception 'No account has this phone number.' using errcode = 'RT001';
  end if;

  if nullif(btrim(p_booking_code), '') is not null then
    select b.id, l.trip_id into v_booking, v_trip
    from public.bookings b
    join public.booking_legs l on l.booking_id = b.id
    join public.trips t on t.id = l.trip_id
    where b.code = upper(btrim(p_booking_code))
      and (b.passenger_id = v_person or t.driver_id = v_person)
    order by l.seq
    limit 1;
    if v_booking is null then
      raise exception 'Booking % is not one this person made or drove.', upper(btrim(p_booking_code)) using errcode = 'RT001';
    end if;
  end if;

  if char_length(btrim(coalesce(p_description, ''))) not between 10 and 4000 then
    raise exception 'Describe the complaint in 10 to 4,000 characters.' using errcode = 'RT001';
  end if;

  insert into public.complaints (raised_by, booking_id, trip_id, category, description)
  values (v_person, v_booking, v_trip, p_category, btrim(p_description))
  returning id into v_id;

  insert into public.complaint_events (complaint_id, actor_id, note)
  values (v_id, v_admin, 'Written down by staff from a call or message.');
  return v_id;
end;
$$;

create or replace function public.refund_by_staff(p_booking_id uuid, p_amount_paise integer, p_note text, p_user_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_payment uuid;
  v_left integer;
  v_id uuid;
begin
  if not exists (select 1 from public.user_roles where user_id = p_user_id and role = 'admin') then
    raise exception 'Only staff can do this.' using errcode = 'RT001';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Say why this refund is given (5 to 300 characters).' using errcode = 'RT001';
  end if;
  if coalesce(p_amount_paise, 0) <= 0 then
    raise exception 'Give an amount above zero.' using errcode = 'RT001';
  end if;

  -- One refund at a time per booking, so two staff cannot both refund the same rupees.
  perform 1 from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'This booking could not be found.' using errcode = 'RT001';
  end if;

  select pay.id, pay.amount_paise - coalesce((select sum(r.amount_paise) from public.refunds r where r.payment_id = pay.id), 0)
    into v_payment, v_left
  from public.payments pay
  where pay.booking_id = p_booking_id and pay.status = 'captured'
  order by 2 desc
  limit 1;

  if v_payment is null then
    raise exception 'Nothing was paid for this booking.' using errcode = 'RT001';
  end if;
  if p_amount_paise > v_left then
    raise exception 'At most % can be refunded on this payment.', private.format_rupees(v_left) using errcode = 'RT001';
  end if;

  insert into public.refunds (payment_id, booking_id, amount_paise, reason, note, initiated_by)
  values (v_payment, p_booking_id, p_amount_paise, 'admin_decision', btrim(p_note), p_user_id)
  returning id into v_id;
  insert into public.audit_log (actor_id, action, entity, entity_id, after)
  values (p_user_id, 'refund.decided_by_staff', 'refunds', v_id::text, jsonb_build_object('status', 'pending'));
  return v_id;
end;
$$;

create or replace function private.sos_text(p_alert_id uuid, p_backup boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(
    case
      when p_backup then 'SOS alert, nobody has picked it up yet. '
      else 'SOS alert. '
    end
    || to_char(a.created_at at time zone 'Asia/Kolkata', 'HH24:MI') || ': '
    || coalesce(nullif(btrim(rp.full_name), ''), 'A passenger')
    || coalesce(' ' || private.phone_display(rp.phone), '')
    || case
         when t.id is null then ', not on a trip'
         else ', ' || oc.name || ' to ' || dc.name || ', ' || v.registration_number
           || ', driver ' || coalesce(dr.display_name, 'unknown')
           || coalesce(' ' || private.phone_display(dp.phone), '')
       end
    || case
         when a.lat is null or a.lng is null then '. No location sent.'
         else '. Map: https://www.openstreetmap.org/?mlat=' || round(a.lat::numeric, 5)
           || '&mlon=' || round(a.lng::numeric, 5)
       end
    || ' Open the SOS page and tap I''m on it.',
    480)
  from public.sos_alerts a
  join public.profiles rp on rp.id = a.raised_by
  left join public.trips t on t.id = a.trip_id
  left join public.routes r on r.id = t.route_id
  left join public.cities oc on oc.id = r.origin_city_id
  left join public.cities dc on dc.id = r.dest_city_id
  left join public.drivers dr on dr.user_id = t.driver_id
  left join public.profiles dp on dp.id = t.driver_id
  left join public.vehicles v on v.id = t.vehicle_id
  where a.id = p_alert_id;
$$;
