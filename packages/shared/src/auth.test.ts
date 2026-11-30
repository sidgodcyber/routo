import { describe, expect, it } from 'vitest';
import {
  availableModes,
  formatIndianMobile,
  isAdmin,
  otpSchema,
  parseIndianMobile,
  phoneInputSchema,
  profileFormSchema,
  profileFormToRow,
  staffSignInSchema,
  toE164,
  toStoredPhone,
} from './auth.ts';

describe('parseIndianMobile', () => {
  it('accepts the ways people type the same number', () => {
    for (const input of [
      '9876543210',
      '98765 43210',
      '98765-43210',
      '+91 98765 43210',
      '+919876543210',
      '919876543210',
      '098765 43210',
      '(98765) 43210',
    ]) {
      expect(parseIndianMobile(input), input).toBe('9876543210');
    }
  });

  it('accepts every valid first digit, 6 to 9', () => {
    for (const first of ['6', '7', '8', '9']) {
      expect(parseIndianMobile(`${first}123456789`)).toBe(`${first}123456789`);
    }
  });

  it('refuses landlines, short numbers, letters and other countries', () => {
    for (const input of ['5123456789', '012345678', '98765432', '98765432101', 'abcdefghij', '+1 4155552671', '+44 7700900123', '']) {
      expect(parseIndianMobile(input), input).toBeNull();
    }
  });
});

describe('phone formats', () => {
  it('converts between the national, stored and E.164 forms', () => {
    expect(toE164('9876543210')).toBe('+919876543210');
    expect(toStoredPhone('9876543210')).toBe('919876543210');
    expect(formatIndianMobile('919876543210')).toBe('+91 98765 43210');
    expect(formatIndianMobile('not a number')).toBe('not a number');
  });
});

describe('phone and OTP inputs', () => {
  it('returns the national number from a valid input', () => {
    expect(phoneInputSchema.parse(' +91 98765 43210 ')).toBe('9876543210');
  });

  it('explains what is wrong with an invalid number', () => {
    const result = phoneInputSchema.safeParse('12345');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Enter a 10-digit Indian mobile number');
  });

  it('asks for a number when the field is empty', () => {
    expect(phoneInputSchema.safeParse('   ').error?.issues[0]?.message).toBe('Enter your mobile number');
  });

  it('takes exactly six digits for the OTP', () => {
    expect(otpSchema.safeParse('123456').success).toBe(true);
    expect(otpSchema.safeParse(' 123456 ').success).toBe(true);
    expect(otpSchema.safeParse('12345').success).toBe(false);
    expect(otpSchema.safeParse('1234567').success).toBe(false);
    expect(otpSchema.safeParse('12a456').success).toBe(false);
  });
});

describe('profile form', () => {
  it('accepts a name and gender on their own', () => {
    const form = profileFormSchema.parse({ fullName: ' Riya Sharma ', gender: 'female' });
    expect(profileFormToRow(form)).toEqual({
      full_name: 'Riya Sharma',
      gender: 'female',
      emergency_contact_name: null,
      emergency_contact_phone: null,
    });
  });

  it('stores the emergency number the way the database expects', () => {
    const form = profileFormSchema.parse({
      fullName: 'Riya Sharma',
      gender: 'undisclosed',
      emergencyContactName: 'Meena Sharma',
      emergencyContactPhone: '98123 45678',
    });
    expect(profileFormToRow(form).emergency_contact_phone).toBe('919812345678');
  });

  it('refuses half an emergency contact', () => {
    const result = profileFormSchema.safeParse({ fullName: 'Riya', gender: 'female', emergencyContactName: 'Meena' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['emergencyContactPhone']);
  });

  it('refuses a one-letter name and an unknown gender', () => {
    expect(profileFormSchema.safeParse({ fullName: 'R', gender: 'female' }).success).toBe(false);
    expect(profileFormSchema.safeParse({ fullName: 'Riya', gender: 'unknown' }).success).toBe(false);
  });
});

describe('staff sign-in', () => {
  it('needs an email and a password', () => {
    expect(staffSignInSchema.safeParse({ email: 'ops@routo.in', password: 'x' }).success).toBe(true);
    expect(staffSignInSchema.safeParse({ email: 'ops', password: 'x' }).success).toBe(false);
    expect(staffSignInSchema.safeParse({ email: 'ops@routo.in', password: '' }).success).toBe(false);
  });
});

describe('roles', () => {
  it('offers driver mode only to drivers', () => {
    expect(availableModes({ roles: ['passenger'] })).toEqual(['passenger']);
    expect(availableModes({ roles: ['passenger', 'driver'] })).toEqual(['passenger', 'driver']);
  });

  it('recognises admins', () => {
    expect(isAdmin({ roles: ['admin'] })).toBe(true);
    expect(isAdmin({ roles: ['passenger', 'driver'] })).toBe(false);
  });
});
