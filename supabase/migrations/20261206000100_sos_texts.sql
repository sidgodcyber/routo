-- Routo: phase 7, SOS text alerts to on-call staff (D81, D82).
--
-- A new SOS queues a text to the on-call number at once. If the alert is
-- still open (nobody tapped "I'm on it") after sos_backup_after_minutes, a
-- second text goes to the backup number. The database decides who gets what;
-- the send-sms Edge Function only delivers what is queued here, through the
-- same SMS provider switch as sign-in codes (D38).
--
-- Delivery is started two ways, both through pg_net where it exists:
--   * at once, when a text is queued (a trigger asks the function to deliver);
--   * every 15 seconds by pg_cron, which also sends backups and retries.
-- The throwaway test database has neither extension; queuing still works.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

-- ---------------------------------------------------------------------------
-- Who gets the texts. Phone numbers of staff are personal data, so they are
-- not in platform_settings (which anyone may read) but in an admin-only row.
-- ---------------------------------------------------------------------------

alter table public.platform_settings
  add column sos_backup_after_minutes integer not null default 2,
  add constraint platform_settings_sos_backup_range check (sos_backup_after_minutes between 1 and 30);

create table public.alert_contacts (
  id boolean primary key default true,
  oncall_name text,
  oncall_phone text,
  backup_name text,
  backup_phone text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id),
  constraint alert_contacts_single_row check (id),
  constraint alert_contacts_oncall_name check (char_length(btrim(oncall_name)) between 1 and 80),
  constraint alert_contacts_backup_name check (char_length(btrim(backup_name)) between 1 and 80),
  -- Stored like profile phones: 91 and the ten-digit mobile number.
  constraint alert_contacts_oncall_phone check (oncall_phone ~ '^91[6-9][0-9]{9}$'),
  constraint alert_contacts_backup_phone check (backup_phone ~ '^91[6-9][0-9]{9}$'),
  constraint alert_contacts_backup_differs check (backup_phone is null or backup_phone is distinct from oncall_phone)
);

insert into public.alert_contacts (id) values (true);

create function private.alert_contacts_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  -- IDs only (D62): the numbers themselves never go into the log.
  insert into public.audit_log (actor_id, action, entity, entity_id)
  values (new.updated_by, 'settings.alert_contacts.updated', 'alert_contacts', null);
  return new;
end;
$$;

create trigger alert_contacts_track
  before update on public.alert_contacts
  for each row execute function private.alert_contacts_track();

alter table public.alert_contacts enable row level security;
grant select, update on public.alert_contacts to authenticated;

create policy "alert_contacts: admin reads" on public.alert_contacts
  for select to authenticated using ((select private.is_admin()));
create policy "alert_contacts: admin updates" on public.alert_contacts
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- The texts, one row each. Staff read them on the SOS page; only the
-- database and the send-sms function (service role) write them.
-- ---------------------------------------------------------------------------

create type public.sms_purpose as enum ('sos_oncall', 'sos_backup');
create type public.sms_status as enum ('queued', 'sending', 'sent', 'failed', 'not_sent');

create table public.sms_messages (
  id uuid primary key default gen_random_uuid(),
  purpose public.sms_purpose not null,
  sos_alert_id uuid not null references public.sos_alerts (id) on delete restrict,
  to_name text,
  to_phone text check (to_phone ~ '^91[6-9][0-9]{9}$'),
  body text not null check (char_length(body) between 1 and 480),
  status public.sms_status not null default 'queued',
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  -- When the sender last took it; a send that never reports back is retried.
  claimed_at timestamptz,
  provider text,
  provider_ref text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint sms_messages_one_per_purpose unique (sos_alert_id, purpose),
  constraint sms_messages_phone_unless_not_sent check (to_phone is not null or status = 'not_sent'),
  constraint sms_messages_sent_has_time check (status <> 'sent' or sent_at is not null)
);

create index sms_messages_due_idx on public.sms_messages (next_attempt_at) where status = 'queued';

create trigger sms_messages_set_updated_at
  before update on public.sms_messages
  for each row execute function private.set_updated_at();

alter table public.sms_messages enable row level security;
grant select on public.sms_messages to authenticated;

create policy "sms_messages: admin reads" on public.sms_messages
  for select to authenticated using ((select private.is_admin()));

-- How many times a text is tried before it is marked failed.
create function private.sms_max_attempts()
returns integer
language sql
immutable
as $$ select 3 $$;

-- "+91 98765 43210"
create function private.phone_display(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_phone ~ '^91[0-9]{10}$' then '+91 ' || substr(p_phone, 3, 5) || ' ' || substr(p_phone, 8)
    else p_phone
  end;
$$;

-- The text itself: who, which trip and car, where, and what to do. Kept short
-- enough for two SMS parts.
create function private.sos_text(p_alert_id uuid, p_backup boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(
    case
      when p_backup then 'Routo SOS, nobody has picked it up yet. '
      else 'Routo SOS. '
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

-- Queues one text for an alert. With no number set, the row is kept as not
-- sent with the reason, so the SOS page says why nobody was texted.
create function private.sos_queue_text(p_alert_id uuid, p_purpose public.sms_purpose)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_phone text;
begin
  select case when p_purpose = 'sos_oncall' then c.oncall_name else c.backup_name end,
         case when p_purpose = 'sos_oncall' then c.oncall_phone else c.backup_phone end
    into v_name, v_phone
  from public.alert_contacts c;

  insert into public.sms_messages (purpose, sos_alert_id, to_name, to_phone, body, status, error)
  values (
    p_purpose, p_alert_id, v_name, v_phone,
    private.sos_text(p_alert_id, p_purpose = 'sos_backup'),
    case when v_phone is null then 'not_sent'::public.sms_status else 'queued'::public.sms_status end,
    case
      when v_phone is not null then null
      when p_purpose = 'sos_oncall' then 'No on-call number is set.'
      else 'No backup number is set.'
    end
  )
  on conflict (sos_alert_id, purpose) do nothing;
end;
$$;

-- A new SOS texts the on-call number. Nothing here may stop the alert itself
-- reaching the dashboard (D25), so a failure is only a warning in the log.
create function private.sos_alerts_text_oncall()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform private.sos_queue_text(new.id, 'sos_oncall');
  exception when others then
    raise warning 'SOS % could not be queued for a text: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

create trigger sos_alerts_20_text_oncall
  after insert on public.sos_alerts
  for each row execute function private.sos_alerts_text_oncall();

-- Alerts still open after the wait get a text to the backup. Older than an
-- hour are left alone: by then people are on it some other way.
create function private.sos_escalate()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_wait integer;
  v_alert uuid;
  v_count integer := 0;
begin
  select sos_backup_after_minutes into v_wait from public.platform_settings;
  for v_alert in
    select a.id
    from public.sos_alerts a
    where a.status = 'open'
      and a.created_at <= now() - make_interval(mins => v_wait)
      and a.created_at > now() - interval '1 hour'
      and not exists (
        select 1 from public.sms_messages m where m.sos_alert_id = a.id and m.purpose = 'sos_backup'
      )
    order by a.created_at
  loop
    perform private.sos_queue_text(v_alert, 'sos_backup');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Delivery
-- ---------------------------------------------------------------------------

-- Where the send-sms function is. Set per stack: supabase/seed.sql for the
-- local one, a line of SQL for a hosted project (README). Not readable
-- through the API.
create table private.sms_dispatch (
  id boolean primary key default true check (id),
  url text not null check (url ~ '^https?://')
);

-- Asks send-sms to deliver what is queued. Calling it more often than needed
-- does no harm: the function only sends rows it claims here, each once.
create function private.sms_kick()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  select url into v_url from private.sms_dispatch;
  if v_url is null then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    body := '{"deliver":"queued"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'send-sms could not be called: %', sqlerrm;
end;
$$;

create function private.sms_messages_kick()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from inserted where status = 'queued') then
    perform private.sms_kick();
  end if;
  return null;
end;
$$;

create trigger sms_messages_kick
  after insert on public.sms_messages
  referencing new table as inserted
  for each statement execute function private.sms_messages_kick();

-- Every 15 seconds: backups, texts stuck mid-send, and retries that are due.
create function private.sms_tick()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.sos_escalate();

  -- A send that never reported back (the function stopped) is tried again.
  update public.sms_messages
  set status = case when attempts >= private.sms_max_attempts() then 'failed'::public.sms_status else 'queued'::public.sms_status end,
      error = coalesce(error, 'The sender stopped before reporting back.')
  where status = 'sending' and claimed_at < now() - interval '2 minutes';

  if exists (select 1 from public.sms_messages where status = 'queued' and next_attempt_at <= now()) then
    perform private.sms_kick();
  end if;
end;
$$;

-- The send-sms function takes up to p_limit due texts; each is marked as
-- being sent, so two deliveries at once never send the same text twice.
create function public.sms_claim(p_limit integer default 20)
returns table (id uuid, to_phone text, body text, attempts smallint)
language sql
volatile
security definer
set search_path = ''
as $$
  update public.sms_messages m
  set status = 'sending', attempts = m.attempts + 1, claimed_at = now()
  where m.id in (
    select q.id from public.sms_messages q
    where q.status = 'queued' and q.next_attempt_at <= now()
    order by q.created_at
    for update skip locked
    limit greatest(1, least(p_limit, 100))
  )
  returning m.id, m.to_phone, m.body, m.attempts;
$$;

-- What happened to one claimed text. 'retry' waits a little longer each time
-- and gives up after sms_max_attempts.
create function public.sms_report(p_id uuid, p_outcome text, p_provider text, p_provider_ref text, p_error text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'not_sent') then
    raise exception 'Unknown outcome %', p_outcome;
  end if;
  update public.sms_messages m
  set status = case
        when p_outcome = 'sent' then 'sent'::public.sms_status
        when p_outcome = 'not_sent' then 'not_sent'::public.sms_status
        when p_outcome = 'failed' or m.attempts >= private.sms_max_attempts() then 'failed'::public.sms_status
        else 'queued'::public.sms_status
      end,
      sent_at = case when p_outcome = 'sent' then now() else m.sent_at end,
      next_attempt_at = case when p_outcome = 'retry' then now() + make_interval(secs => 20 * m.attempts) else m.next_attempt_at end,
      provider = coalesce(p_provider, m.provider),
      provider_ref = coalesce(p_provider_ref, m.provider_ref),
      error = case when p_outcome = 'sent' then null else left(coalesce(p_error, m.error), 500) end
  where m.id = p_id and m.status = 'sending';
end;
$$;

revoke execute on function public.sms_claim(integer) from public, anon, authenticated;
revoke execute on function public.sms_report(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.sms_claim(integer) to service_role;
grant execute on function public.sms_report(uuid, text, text, text, text) to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('routo-sms-tick', '15 seconds', 'select private.sms_tick()');
  end if;
end;
$$;
