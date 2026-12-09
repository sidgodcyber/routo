/**
 * Screens both apps show. They hold only what is being typed; everything
 * else, including what happens on submit, comes in as props from the app.
 */
import {
  type Account,
  type ProfileForm,
  type ProfileFormErrors,
  type ProfileFormInput,
  formatIndianMobile,
  otpSchema,
  parseProfileForm,
  phoneInputSchema,
} from '@routo/shared';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AppText, Avatar, Button, Card, ChoiceChips, ErrorBanner, ListRow, Screen, Stack, TextField, Wordmark } from './components.tsx';
import { colors } from './theme.ts';

export const GENDER_CHOICES = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
] as const;

const GENDER_LABELS: Record<string, string> = Object.fromEntries(GENDER_CHOICES.map((c) => [c.value, c.label]));

export function LoadingScreen() {
  return (
    <Screen scroll={false}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Loading" />
      </View>
    </Screen>
  );
}

/** A short message with an optional action: placeholders, problems, empty states. */
export function MessageScreen({
  title,
  body,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}) {
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: 12, paddingHorizontal: 8 }}>
        <AppText variant="title">{title}</AppText>
        <AppText tone="secondary">{body}</AppText>
        {actionLabel !== undefined && onAction !== undefined && <Button label={actionLabel} onPress={onAction} />}
        {secondaryActionLabel !== undefined && onSecondaryAction !== undefined && (
          <Button label={secondaryActionLabel} variant="secondary" onPress={onSecondaryAction} />
        )}
      </View>
    </Screen>
  );
}

export type SignInStepView = 'phone' | 'code';

export interface PhoneSignInProps {
  appName: string;
  /** A word after the wordmark, such as "Partner". */
  brandLabel?: string;
  tagline: string;
  step: SignInStepView;
  /** The ten-digit number the code was sent to, shown on the code step. */
  phone: string;
  busy: boolean;
  error: string | null;
  onSubmitPhone: (nationalNumber: string) => void;
  onSubmitCode: (code: string) => void;
  onChangeNumber: () => void;
  onResendCode: () => void;
  /** Extra content below the form, such as a development preview link. */
  footer?: ReactNode;
}

export function PhoneSignInScreen(props: PhoneSignInProps) {
  return (
    <Screen>
      <View style={{ gap: 12, paddingTop: 40, paddingBottom: 16 }}>
        <Wordmark height={36} name={props.appName.replace(/ Partner$/, '')} {...(props.brandLabel !== undefined && { label: props.brandLabel })} />
        <AppText tone="secondary">{props.tagline}</AppText>
      </View>
      {props.step === 'phone' ? <PhoneStep {...props} /> : <CodeStep {...props} />}
      {props.footer}
    </Screen>
  );
}

function PhoneStep({ busy, error, onSubmitPhone }: PhoneSignInProps) {
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();

  const submit = () => {
    const parsed = phoneInputSchema.safeParse(value);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    onSubmitPhone(parsed.data);
  };

  return (
    <Stack>
      <AppText variant="title">Sign in with your mobile number</AppText>
      <TextField
        label="Mobile number"
        prefix="+91"
        value={value}
        onChangeText={setValue}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        maxLength={14}
        autoFocus
        error={fieldError}
        hint="We will send a 6-digit code by SMS."
      />
      <ErrorBanner message={error} />
      <Button label="Send code" onPress={submit} busy={busy} />
    </Stack>
  );
}

function CodeStep({ phone, busy, error, onSubmitCode, onChangeNumber, onResendCode }: PhoneSignInProps) {
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();

  const submit = () => {
    const parsed = otpSchema.safeParse(value);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    onSubmitCode(parsed.data);
  };

  return (
    <Stack>
      <AppText variant="title">Enter the code</AppText>
      <AppText tone="muted">Sent by SMS to {formatIndianMobile(phone)}.</AppText>
      <TextField
        label="6-digit code"
        value={value}
        onChangeText={setValue}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={6}
        autoFocus
        large
        error={fieldError}
      />
      <ErrorBanner message={error} />
      <Button label="Sign in" onPress={submit} busy={busy} />
      <Button label="Send a new code" variant="quiet" onPress={onResendCode} disabled={busy} />
      <Button label="Use a different number" variant="quiet" onPress={onChangeNumber} disabled={busy} />
    </Stack>
  );
}

export interface ProfileFormProps {
  title: string;
  intro: string;
  initial: ProfileFormInput;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: (form: ProfileForm) => void;
  onCancel?: () => void;
}

export function ProfileFormScreen({ title, intro, initial, submitLabel, busy, error, onSubmit, onCancel }: ProfileFormProps) {
  const [input, setInput] = useState<ProfileFormInput>(initial);
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  const set = (field: keyof ProfileFormInput) => (value: string) => setInput((current) => ({ ...current, [field]: value }));

  const submit = () => {
    const result = parseProfileForm(input);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.form);
  };

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <AppText variant="title">{title}</AppText>
        <AppText tone="secondary">{intro}</AppText>
      </View>
      <Card>
        <TextField
          label="Full name"
          value={input.fullName}
          onChangeText={set('fullName')}
          autoComplete="name"
          textContentType="name"
          maxLength={80}
          error={errors.fullName}
          hint="As on your ID. Drivers see it on the passenger list."
        />
        <ChoiceChips
          label="Gender"
          options={GENDER_CHOICES}
          selected={GENDER_CHOICES.find((c) => c.value === input.gender)?.value}
          onSelect={set('gender')}
          error={errors.gender}
        />
      </Card>
      <Card>
        <AppText variant="heading">Emergency contact (optional)</AppText>
        <AppText variant="small" tone="muted">
          Someone we can call if you raise an SOS during a ride.
        </AppText>
        <TextField
          label="Their name"
          value={input.emergencyContactName}
          onChangeText={set('emergencyContactName')}
          maxLength={80}
          error={errors.emergencyContactName}
        />
        <TextField
          label="Their mobile number"
          prefix="+91"
          value={input.emergencyContactPhone}
          onChangeText={set('emergencyContactPhone')}
          keyboardType="phone-pad"
          maxLength={14}
          error={errors.emergencyContactPhone}
        />
      </Card>
      <ErrorBanner message={error} />
      <Stack gap="sm">
        <Button label={submitLabel} onPress={submit} busy={busy} />
        {onCancel !== undefined && <Button label="Cancel" variant="quiet" onPress={onCancel} disabled={busy} />}
      </Stack>
    </Screen>
  );
}

export interface AccountScreenProps {
  account: Account;
  /** A line about this app, e.g. "Driver KYC: submitted". */
  note?: string;
  busy: boolean;
  onEditProfile: () => void;
  onSignOut: () => void;
  /** What this app adds to the profile, such as the partner app's documents and vehicles. */
  children?: ReactNode;
}

export function AccountScreen({ account, note, busy, onEditProfile, onSignOut, children }: AccountScreenProps) {
  const name = account.full_name ?? 'Your profile';
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 8 }}>
        <Avatar name={name} large />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="title">{name}</AppText>
          <AppText tone="secondary">{account.phone === null ? 'No mobile number' : formatIndianMobile(account.phone)}</AppText>
        </View>
      </View>
      <Card>
        <ListRow icon="person-outline" title="Gender" detail={account.gender === null ? 'Not set' : (GENDER_LABELS[account.gender] ?? account.gender)} />
        <ListRow
          icon="call-outline"
          title="Emergency contact"
          detail={
            account.emergency_contact_name === null || account.emergency_contact_phone === null
              ? 'Not set'
              : `${account.emergency_contact_name}, ${formatIndianMobile(account.emergency_contact_phone)}`
          }
        />
        {note !== undefined && (
          <AppText variant="small" tone="muted">
            {note}
          </AppText>
        )}
        <Button label="Edit profile" variant="secondary" onPress={onEditProfile} disabled={busy} />
      </Card>
      {children}
      <Button label="Sign out" variant="quiet" onPress={onSignOut} busy={busy} />
    </Screen>
  );
}
