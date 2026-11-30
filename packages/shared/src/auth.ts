import { z } from 'zod';
import { genderSchema } from './enums.ts';

/**
 * Indian mobile numbers. People type them every way: "98765 43210",
 * "+91 98765-43210", "098765 43210", "919876543210". All of those mean one
 * number, which Supabase stores as "919876543210" (country code, no "+").
 */
const INDIAN_MOBILE = /^[6-9]\d{9}$/;

export const INDIA_COUNTRY_CODE = '91';

/** The ten-digit national number, or null if `input` is not an Indian mobile number. */
export function parseIndianMobile(input: string): string | null {
  let digits = input.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) {
    if (!digits.startsWith('+91')) {
      return null;
    }
    digits = digits.slice(3);
  } else if (digits.length === 12 && digits.startsWith(INDIA_COUNTRY_CODE)) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return INDIAN_MOBILE.test(digits) ? digits : null;
}

/** "+919876543210": what Supabase Auth expects when sending an OTP. */
export function toE164(nationalNumber: string): string {
  return `+${INDIA_COUNTRY_CODE}${nationalNumber}`;
}

/** "919876543210": how the number is stored in auth.users and profiles. */
export function toStoredPhone(nationalNumber: string): string {
  return `${INDIA_COUNTRY_CODE}${nationalNumber}`;
}

/** "+91 98765 43210", for showing a stored or national number back to people. */
export function formatIndianMobile(phone: string): string {
  const national = parseIndianMobile(phone);
  if (national === null) {
    return phone;
  }
  return `+91 ${national.slice(0, 5)} ${national.slice(5)}`;
}

export const phoneInputSchema = z
  .string()
  .trim()
  .min(1, 'Enter your mobile number')
  .transform((value, ctx) => {
    const national = parseIndianMobile(value);
    if (national === null) {
      ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit Indian mobile number' });
      return z.NEVER;
    }
    return national;
  });

export const OTP_LENGTH = 6;

export const otpSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`);

const personName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 letters')
  .max(80, 'Keep it under 80 characters');

/**
 * The profile form. Mirrors the CHECK constraints on public.profiles, so a
 * value this accepts is a value the database accepts.
 */
export const profileFormSchema = z
  .object({
    fullName: personName,
    gender: genderSchema,
    emergencyContactName: personName.optional(),
    emergencyContactPhone: phoneInputSchema.optional(),
  })
  .refine((v) => (v.emergencyContactName === undefined) === (v.emergencyContactPhone === undefined), {
    message: 'Add both a name and a number for your emergency contact, or neither',
    path: ['emergencyContactPhone'],
  });

export type ProfileForm = z.infer<typeof profileFormSchema>;

/** The columns of public.profiles that a profile form writes. */
export function profileFormToRow(form: ProfileForm) {
  return {
    full_name: form.fullName,
    gender: form.gender,
    emergency_contact_name: form.emergencyContactName ?? null,
    emergency_contact_phone:
      form.emergencyContactPhone === undefined ? null : toStoredPhone(form.emergencyContactPhone),
  };
}

/** The profile form as typed: every field is text, and blank means "not given". */
export interface ProfileFormInput {
  fullName: string;
  gender: string | undefined;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

export type ProfileFormErrors = Partial<Record<keyof ProfileFormInput, string>>;

export type ProfileFormResult = { ok: true; form: ProfileForm } | { ok: false; errors: ProfileFormErrors };

/** Checks what was typed, and says what is wrong next to the field it is about. */
export function parseProfileForm(input: ProfileFormInput): ProfileFormResult {
  const blankToUndefined = (value: string) => (value.trim() === '' ? undefined : value);
  const result = profileFormSchema.safeParse({
    fullName: input.fullName,
    gender: input.gender,
    emergencyContactName: blankToUndefined(input.emergencyContactName),
    emergencyContactPhone: blankToUndefined(input.emergencyContactPhone),
  });
  if (result.success) return { ok: true, form: result.data };

  const errors: ProfileFormErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as keyof ProfileFormInput;
    const message = field === 'gender' ? 'Choose one' : issue.message;
    errors[field] ??= message;
  }
  return { ok: false, errors };
}

/** What a profile form starts with when editing an existing profile. */
export function profileFormInputFrom(
  account: Pick<Account, 'full_name' | 'gender' | 'emergency_contact_name' | 'emergency_contact_phone'> | null,
): ProfileFormInput {
  return {
    fullName: account?.full_name ?? '',
    gender: account?.gender ?? undefined,
    emergencyContactName: account?.emergency_contact_name ?? '',
    emergencyContactPhone:
      account?.emergency_contact_phone == null ? '' : (parseIndianMobile(account.emergency_contact_phone) ?? ''),
  };
}

export const staffSignInSchema = z.object({
  email: z.email('Enter your work email'),
  password: z.string().min(1, 'Enter your password'),
});

export type StaffSignIn = z.infer<typeof staffSignInSchema>;

/** The shape returned by the database function public.my_account(). */
export const accountSchema = z.object({
  user_id: z.uuid(),
  phone: z.string().nullable(),
  full_name: z.string().nullable(),
  gender: genderSchema.nullable(),
  emergency_contact_name: z.string().nullable(),
  emergency_contact_phone: z.string().nullable(),
  profile_complete: z.boolean(),
  roles: z.array(z.enum(['passenger', 'driver', 'admin'])),
  driver_kyc_status: z.enum(['draft', 'submitted', 'approved', 'rejected', 'suspended']).nullable(),
});

export type Account = z.infer<typeof accountSchema>;

/** Drivers have started KYC in Routo Partner. Everyone is also a passenger. */
export function isDriver(account: Pick<Account, 'roles'>): boolean {
  return account.roles.includes('driver');
}

export function isAdmin(account: Pick<Account, 'roles'>): boolean {
  return account.roles.includes('admin');
}
