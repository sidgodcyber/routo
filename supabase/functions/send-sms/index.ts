// Text messages: SOS alerts to on-call staff, and sign-in codes once the Send SMS hook points here (D38, D82).
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { handleSendSms, smsSenderFrom } from '../_shared/sms.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sender = smsSenderFrom((name) => Deno.env.get(name));
const hookSecret = Deno.env.get('SEND_SMS_HOOK_SECRET') ?? null;

Deno.serve((req) => handleSendSms(req, { db, sender, hookSecret }));
