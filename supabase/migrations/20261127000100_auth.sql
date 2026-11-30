-- Routo: phase 2, authentication rules.
--
-- Passengers and drivers sign in with a phone number and an OTP. Staff sign in
-- to the admin dashboard with email and password, and those accounts are only
-- ever created by server code with the service role key
-- (scripts/create-staff-user.mjs), which stamps app_metadata.routo_staff.
-- Anyone calling the public sign-up endpoint with an email is refused here,
-- because Supabase cannot disable sign-up for one provider only.

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_staff boolean := coalesce((new.raw_app_meta_data ->> 'routo_staff')::boolean, false);
begin
  if nullif(new.phone, '') is null and not v_is_staff then
    raise exception 'Sign up with a phone number. Staff accounts are created by an administrator.'
      using errcode = '42501';
  end if;

  insert into public.profiles (id, phone, full_name)
  values (
    new.id,
    nullif(new.phone, ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), '')
  )
  on conflict (id) do nothing;

  -- Staff are not passengers; the admin role is granted separately.
  if not v_is_staff then
    insert into public.user_roles (user_id, role)
    values (new.id, 'passenger')
    on conflict do nothing;
  end if;

  return new;
end;
$$;

-- When a user confirms a new phone number, keep the profile in step.
create function private.handle_user_phone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set phone = nullif(new.phone, '')
  where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_phone_changed
  after update of phone on auth.users
  for each row
  when (old.phone is distinct from new.phone)
  execute function private.handle_user_phone_change();

-- ---------------------------------------------------------------------------
-- What the apps need to know about the signed-in user, in one call.
-- SECURITY INVOKER: it reads through the caller's own row level security.
-- ---------------------------------------------------------------------------

create function public.my_account()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'phone', p.phone,
    'full_name', p.full_name,
    'gender', p.gender,
    'emergency_contact_name', p.emergency_contact_name,
    'emergency_contact_phone', p.emergency_contact_phone,
    'profile_complete', p.full_name is not null,
    'roles', coalesce(
      (select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id = p.id),
      '[]'::jsonb
    ),
    'driver_kyc_status', (select d.kyc_status from public.drivers d where d.user_id = p.id)
  )
  from public.profiles p
  where p.id = (select auth.uid());
$$;

revoke execute on function public.my_account() from public;
grant execute on function public.my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Profile values a client may write are checked here as well as in the app.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add constraint profiles_emergency_phone_format
    check (emergency_contact_phone is null or emergency_contact_phone ~ '^91[6-9][0-9]{9}$'),
  add constraint profiles_emergency_name_length
    check (emergency_contact_name is null or char_length(btrim(emergency_contact_name)) between 2 and 80),
  add constraint profiles_emergency_contact_complete
    check ((emergency_contact_name is null) = (emergency_contact_phone is null)),
  add constraint profiles_emergency_not_self
    check (emergency_contact_phone is null or emergency_contact_phone is distinct from phone);
