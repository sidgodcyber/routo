-- Routo: let server code create staff accounts through the Supabase Auth admin API.
--
-- 20261127000100_auth.sql refused any new auth user without a phone number
-- unless app_metadata.routo_staff was set, and checked it in the INSERT
-- trigger. Supabase Auth inserts the user first and writes app_metadata in a
-- later UPDATE of the same transaction, so the stamp is never there at insert
-- time and every staff account was refused.
--
-- The check now runs at commit, by a deferred constraint trigger that reads
-- the row as it stands then. A public email sign-up never carries the stamp,
-- because only the service role can set app_metadata, so it is still refused.
-- Supabase has no setting to turn off email sign-up while keeping phone
-- sign-up, which is why this lives in the database.

-- Every new user gets a profile. Only phone users are passengers: a user
-- without a phone is either staff or refused at commit.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, phone, full_name)
  values (
    new.id,
    nullif(new.phone, ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), '')
  )
  on conflict (id) do nothing;

  if nullif(new.phone, '') is not null then
    insert into public.user_roles (user_id, role)
    values (new.id, 'passenger')
    on conflict do nothing;
  end if;

  return new;
end;
$$;

create function private.check_new_user_allowed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user auth.users%rowtype;
begin
  -- NEW is the row as first inserted; read it as it is at commit.
  select * into v_user from auth.users where id = new.id;
  if not found then
    return null;
  end if;

  if nullif(v_user.phone, '') is null
     and coalesce((v_user.raw_app_meta_data ->> 'routo_staff')::boolean, false) is not true then
    raise exception 'Sign up with a phone number. Staff accounts are created by an administrator.'
      using errcode = '42501';
  end if;

  return null;
end;
$$;

create constraint trigger on_auth_user_created_check
  after insert on auth.users
  deferrable initially deferred
  for each row execute function private.check_new_user_allowed();
