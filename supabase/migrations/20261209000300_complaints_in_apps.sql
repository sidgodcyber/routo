-- Doorway: phase 8, complaints raised and followed in the apps (D24, D84, D102).
--
-- A passenger complains about a booking, a driver about a booking on their
-- trip, from the app; both see their complaints with the deadline, where each
-- stands, and the decision staff wrote. Staff notes stay with staff.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

-- ---------------------------------------------------------------------------
-- Two gaps closed
-- ---------------------------------------------------------------------------

-- Staff notes are for staff only (D84). The first policy let the person who
-- complained read every event on their complaint, notes included. Nothing
-- read them yet; the apps get what they need from my_complaints().
drop policy "complaint_events: readable with the complaint" on public.complaint_events;
create policy "complaint_events: admin reads" on public.complaint_events
  for select to authenticated
  using ((select private.is_admin()));

-- A complaint could name any trip. Now it must be one the person rode or drove.
drop policy "complaints: raise about own booking" on public.complaints;
create policy "complaints: raise about own booking" on public.complaints
  for insert to authenticated
  with check (
    raised_by = (select auth.uid())
    and (booking_id is null or private.owns_booking(booking_id) or private.drives_booking(booking_id))
    and (trip_id is null or private.rides_trip(trip_id) or private.drives_trip(trip_id))
  );

-- ---------------------------------------------------------------------------
-- Raising and following a complaint
-- ---------------------------------------------------------------------------

-- A complaint about a booking: the passenger's own, or one on a trip the
-- caller drove. The trip is filled in from the booking. One open complaint
-- per person per booking, so a second tap does not file it twice.
create function public.complaint_raise(p_booking_id uuid, p_category public.complaint_category, p_description text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trip uuid;
  v_text text := btrim(coalesce(p_description, ''));
  v_id uuid;
begin
  select l.trip_id into v_trip
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  join public.trips t on t.id = l.trip_id
  where b.id = p_booking_id
    and b.status in ('confirmed', 'completed', 'cancelled')
    and (b.passenger_id = v_uid or t.driver_id = v_uid)
  order by (t.driver_id = v_uid) desc, l.seq
  limit 1;
  if v_trip is null then
    raise exception 'This booking is not one of yours.' using errcode = 'RT001';
  end if;
  if char_length(v_text) < 10 then
    raise exception 'Tell us what happened (at least 10 characters).' using errcode = 'RT001';
  end if;
  if char_length(v_text) > 2000 then
    raise exception 'Keep it to 2,000 characters.' using errcode = 'RT001';
  end if;
  if exists (
    select 1 from public.complaints c
    where c.raised_by = v_uid and c.booking_id = p_booking_id and c.status in ('open', 'in_review')
  ) then
    raise exception 'You already have an open complaint about this booking. We will reply to that one.' using errcode = 'RT001';
  end if;

  insert into public.complaints (raised_by, booking_id, trip_id, category, description)
  values (v_uid, p_booking_id, v_trip, p_category, v_text)
  returning id into v_id;
  return v_id;
end;
$$;

-- The caller's complaints, newest first: what they wrote, where it stands,
-- the deadline, and the decision once closed. Never staff notes.
create function public.my_complaints()
returns table (
  id uuid,
  category public.complaint_category,
  description text,
  status public.complaint_status,
  created_at timestamptz,
  respond_by timestamptz,
  resolution text,
  resolved_at timestamptz,
  booking_id uuid,
  booking_code text,
  trip_label text,
  departure_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.category, c.description, c.status, c.created_at, c.respond_by,
         case when c.status in ('resolved', 'rejected') then c.resolution end,
         c.resolved_at, c.booking_id, b.code,
         case when c.trip_id is null then null else private.trip_label(c.trip_id) end,
         t.departure_at
  from public.complaints c
  left join public.bookings b on b.id = c.booking_id
  left join public.trips t on t.id = c.trip_id
  where c.raised_by = (select auth.uid())
  order by c.created_at desc
  limit 50;
$$;

revoke execute on function public.complaint_raise(uuid, public.complaint_category, text) from public, anon;
revoke execute on function public.my_complaints() from public, anon;
grant execute on function public.complaint_raise(uuid, public.complaint_category, text) to authenticated;
grant execute on function public.my_complaints() to authenticated;
