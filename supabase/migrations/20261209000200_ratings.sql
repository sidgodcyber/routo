-- Doorway: phase 8, ratings both ways (brief, D84, D101).
--
-- After a ride, the passenger rates the driver and the driver rates each
-- passenger: 1 to 5 stars and an optional comment, once per ride each way,
-- within 14 days of the trip ending. A driver's average is kept on their
-- record for search; a passenger's is for staff.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

-- How long after a trip ends it can still be rated.
create function private.rating_window()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '14 days';
$$;

-- The leg of a booking the caller can rate, which way, and whom: the
-- passenger rates their (first) leg's driver; a driver rates the passenger
-- on the leg they drove. Null when the caller is neither.
create function private.rating_target(p_booking_id uuid, p_uid uuid)
returns table (leg_id uuid, direction public.rating_direction, ratee_id uuid, trip_status public.trip_status, ended_at timestamptz, booking_status public.booking_status)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id,
         case when b.passenger_id = p_uid then 'passenger_to_driver'::public.rating_direction else 'driver_to_passenger'::public.rating_direction end,
         case when b.passenger_id = p_uid then t.driver_id else b.passenger_id end,
         t.status, t.ended_at, b.status
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  join public.trips t on t.id = l.trip_id
  where b.id = p_booking_id
    and (b.passenger_id = p_uid or t.driver_id = p_uid)
  order by (t.driver_id = p_uid) desc, l.seq
  limit 1;
$$;

-- Rates the other side of a completed ride: the passenger rates the driver,
-- the driver rates the passenger. Once each way, within the window.
create function public.rate_ride(p_booking_id uuid, p_stars integer, p_comment text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target record;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into v_target from private.rating_target(p_booking_id, v_uid);
  if not found then
    raise exception 'This ride is not one of yours.' using errcode = 'RT001';
  end if;
  if v_target.booking_status <> 'completed' or v_target.trip_status <> 'completed' then
    raise exception 'A ride can be rated once it has ended.' using errcode = 'RT001';
  end if;
  if v_target.ended_at < now() - private.rating_window() then
    raise exception 'Rides can be rated for 14 days after they end.' using errcode = 'RT001';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'Choose 1 to 5 stars.' using errcode = 'RT001';
  end if;
  if char_length(v_comment) > 500 then
    raise exception 'Keep the comment to 500 characters.' using errcode = 'RT001';
  end if;

  begin
    insert into public.ratings (booking_leg_id, direction, rater_id, ratee_id, stars, comment)
    values (v_target.leg_id, v_target.direction, v_uid, v_target.ratee_id, p_stars, v_comment);
  exception when unique_violation then
    raise exception 'You have already rated this ride.' using errcode = 'RT001';
  end;
end;
$$;

-- What the caller gave for this booking, and whether they still can.
create function public.my_rating(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target record;
  v_given jsonb;
begin
  select * into v_target from private.rating_target(p_booking_id, v_uid);
  if not found then
    raise exception 'This ride is not one of yours.' using errcode = 'RT001';
  end if;
  select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'created_at', r.created_at) into v_given
  from public.ratings r
  where r.booking_leg_id = v_target.leg_id and r.direction = v_target.direction;
  return jsonb_build_object(
    'given', v_given,
    'can_rate', v_given is null and v_target.booking_status = 'completed' and v_target.trip_status = 'completed'
                and v_target.ended_at >= now() - private.rating_window(),
    'rate_until', case when v_target.ended_at is null then null else v_target.ended_at + private.rating_window() end
  );
end;
$$;

-- For the driver, after a trip: each paid booking on it, with the passenger
-- names on its seats and the rating the driver gave, if any.
create function public.trip_ratings(p_trip_id uuid)
returns table (booking_id uuid, booking_code text, passenger_names text, seats integer, stars smallint, can_rate boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_trip public.trips;
begin
  select * into v_trip from public.trips t where t.id = p_trip_id and t.driver_id = (select auth.uid());
  if not found then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  return query
  select b.id, b.code,
         (select string_agg(bs.passenger_name, ', ' order by ts.seat_no)
          from public.booking_seats bs join public.trip_seats ts on ts.id = bs.trip_seat_id
          where bs.booking_leg_id = l.id and bs.status = 'active'),
         (select count(*)::integer from public.booking_seats bs where bs.booking_leg_id = l.id and bs.status = 'active'),
         r.stars,
         r.id is null and b.status = 'completed' and v_trip.status = 'completed'
           and v_trip.ended_at >= now() - private.rating_window()
  from public.booking_legs l
  join public.bookings b on b.id = l.booking_id
  left join public.ratings r on r.booking_leg_id = l.id and r.direction = 'driver_to_passenger'
  where l.trip_id = p_trip_id and b.status in ('confirmed', 'completed')
  order by b.created_at;
end;
$$;

-- A driver's average and count, kept on their record for search (D63).
create function private.ratings_update_driver()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.direction = 'passenger_to_driver' then
    update public.drivers d
    set rating_avg = s.avg, rating_count = s.n
    from (
      select round(avg(r.stars)::numeric, 2) as avg, count(*)::integer as n
      from public.ratings r
      where r.ratee_id = new.ratee_id and r.direction = 'passenger_to_driver'
    ) s
    where d.user_id = new.ratee_id;
  end if;
  return new;
end;
$$;

create trigger ratings_update_driver
  after insert on public.ratings
  for each row execute function private.ratings_update_driver();

-- A rating stays as given: nobody changes or removes one from the apps.
create trigger ratings_append_only
  before update or delete on public.ratings
  for each row execute function private.forbid_change();

-- A passenger's average from drivers, for staff: "4.5 from 6 rides".
create function private.passenger_rating(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('avg', round(avg(r.stars)::numeric, 2), 'count', count(*))
  from public.ratings r
  where r.ratee_id = p_user_id and r.direction = 'driver_to_passenger';
$$;

-- Support's booking page: the ratings given on this booking, both ways, and
-- the passenger's average from drivers.
create function public.booking_ratings_admin(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_passenger uuid;
begin
  perform private.require_admin();
  select passenger_id into v_passenger from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'This booking could not be found.' using errcode = 'RT001';
  end if;
  return jsonb_build_object(
    'ratings', coalesce((
      select jsonb_agg(jsonb_build_object('direction', r.direction, 'stars', r.stars, 'comment', r.comment, 'created_at', r.created_at) order by r.created_at)
      from public.ratings r join public.booking_legs l on l.id = r.booking_leg_id
      where l.booking_id = p_booking_id
    ), '[]'::jsonb),
    'passenger', private.passenger_rating(v_passenger)
  );
end;
$$;

revoke execute on function private.rating_window() from public, anon, authenticated;
revoke execute on function private.rating_target(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.passenger_rating(uuid) from public, anon, authenticated;
revoke execute on function public.rate_ride(uuid, integer, text) from public, anon;
revoke execute on function public.my_rating(uuid) from public, anon;
revoke execute on function public.trip_ratings(uuid) from public, anon;
revoke execute on function public.booking_ratings_admin(uuid) from public, anon;

grant execute on function public.rate_ride(uuid, integer, text) to authenticated;
grant execute on function public.my_rating(uuid) to authenticated;
grant execute on function public.trip_ratings(uuid) to authenticated;
grant execute on function public.booking_ratings_admin(uuid) to authenticated;
