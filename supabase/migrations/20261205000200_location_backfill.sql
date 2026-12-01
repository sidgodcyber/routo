-- Routo: positions recorded without signal arrive later (D79).
--
-- Routo Partner keeps positions it could not send and uploads them when the
-- signal returns, so a trip's route history is complete. Some arrive after
-- the trip has ended (the signal came back at the destination), so the driver
-- may add points to their trip while it runs and for a day after it ends,
-- but only points recorded between the start and the end of the trip.
-- The live map still shows the latest position only (trip_live).

create or replace function public.trip_locations_add(p_trip_id uuid, p_points jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_until timestamptz;
  v_count integer;
begin
  if jsonb_typeof(p_points) is distinct from 'array' or jsonb_array_length(p_points) > 500 then
    raise exception 'Send between 0 and 500 points at a time.' using errcode = 'RT001';
  end if;

  select * into v_trip from public.trips t where t.id = p_trip_id and t.driver_id = (select auth.uid());
  if not found then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;

  if v_trip.status = 'in_progress' then
    -- A phone's clock can be a little ahead.
    v_until := now() + interval '5 minutes';
  elsif v_trip.status = 'completed' and v_trip.ended_at > now() - interval '1 day' then
    v_until := v_trip.ended_at;
  else
    raise exception 'This trip is not running, so its positions cannot be added.' using errcode = 'RT001';
  end if;

  insert into public.trip_locations (trip_id, lat, lng, accuracy_m, speed_mps, heading, recorded_at)
  select p_trip_id, x.lat, x.lng, x.accuracy_m, x.speed_mps, x.heading, x.recorded_at
  from jsonb_to_recordset(p_points) as x (lat double precision, lng double precision, accuracy_m real, speed_mps real, heading real, recorded_at timestamptz)
  where x.recorded_at between v_trip.started_at - interval '5 minutes' and v_until
    and x.lat between -90 and 90
    and x.lng between -180 and 180;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
