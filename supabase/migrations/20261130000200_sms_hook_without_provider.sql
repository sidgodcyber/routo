-- Routo: the Send SMS hook used when no SMS provider is set up.
--
-- Supabase Auth sends every OTP through the Send SMS hook configured in
-- [auth.hook.send_sms] (supabase/config.toml locally, Auth Hooks in the
-- dashboard for a hosted project). The hook is the switch for the SMS
-- provider: point it at this function to send nothing, or at an Edge Function
-- that calls MSG91 to send real messages.
--
-- Test numbers ([auth.sms.test_otp]) never reach the hook: Supabase Auth
-- accepts their fixed code without sending anything. Every other number is
-- refused here with a message that says why.

create function public.send_sms_without_provider(event jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 400,
      'message', 'No SMS provider is set up here, so no code can be sent. Use one of the test numbers.'
    )
  );
$$;

-- Only Supabase Auth may call it; it is not part of the API.
revoke execute on function public.send_sms_without_provider(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.send_sms_without_provider(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;
