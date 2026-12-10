import { fetchPayoutAccount, friendlyError, savePayoutAccount, useAction, useSession } from '@routo/mobile';
import { BRAND, type PayoutAccountErrors, type PayoutAccountInput, parsePayoutAccount } from '@routo/shared';
import { AppText, BottomBar, Button, Card, ErrorBanner, LoadingScreen, Notice, Screen, SectionHeader, TextField } from '@routo/ui';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

const EMPTY: PayoutAccountInput = { holder: '', account: '', confirmAccount: '', ifsc: '', upi: '' };

/** Where weekly payouts are sent: a bank account with its IFSC, a UPI ID, or both (D99). */
export default function PayoutAccountScreen() {
  const { client, userId, serverIsLocal } = useSession();
  const router = useRouter();
  const save = useAction();
  const [input, setInput] = useState<PayoutAccountInput | null>(null);
  const [errors, setErrors] = useState<PayoutAccountErrors>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (userId === null) return;
    fetchPayoutAccount(client, userId)
      .then((a) =>
        setInput(
          a === null
            ? EMPTY
            : {
                holder: a.account_holder_name,
                account: a.bank_account_number ?? '',
                confirmAccount: a.bank_account_number ?? '',
                ifsc: a.ifsc ?? '',
                upi: a.upi_vpa ?? '',
              },
        ),
      )
      .catch((e: unknown) => {
        setLoadError(friendlyError(e, { serverIsLocal }));
        setInput(EMPTY);
      });
  }, [client, userId, serverIsLocal]);

  if (input === null) return <LoadingScreen />;
  const set = (key: keyof PayoutAccountInput) => (value: string) => setInput((current) => ({ ...(current ?? EMPTY), [key]: value }));

  const onSave = () => {
    if (userId === null) return;
    const parsed = parsePayoutAccount(input);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    void save.run(() => savePayoutAccount(client, userId, parsed.account)).then((ok) => ok && router.back());
  };

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Save" onPress={onSave} busy={save.busy} />
        </BottomBar>
      }
    >
      <AppText tone="secondary">
        {BRAND.name} pays you every week for the week before, Monday to Sunday. Use an account in your own name.
      </AppText>
      <Card>
        <TextField
          label="Name on the account"
          value={input.holder}
          onChangeText={set('holder')}
          autoCapitalize="words"
          maxLength={80}
          error={errors.holder}
        />
      </Card>

      <SectionHeader title="Bank account" />
      <Card>
        <TextField
          label="Account number"
          value={input.account}
          onChangeText={set('account')}
          keyboardType="number-pad"
          maxLength={22}
          error={errors.account}
        />
        <TextField
          label="Account number again"
          value={input.confirmAccount}
          onChangeText={set('confirmAccount')}
          keyboardType="number-pad"
          maxLength={22}
          error={errors.confirmAccount}
        />
        <TextField
          label="IFSC"
          value={input.ifsc}
          onChangeText={set('ifsc')}
          placeholder="SBIN0001234"
          autoCapitalize="characters"
          maxLength={11}
          error={errors.ifsc}
        />
      </Card>

      <SectionHeader title="Or UPI" />
      <Card>
        <TextField
          label="UPI ID (optional)"
          value={input.upi}
          onChangeText={set('upi')}
          placeholder="name@okaxis"
          autoCapitalize="none"
          keyboardType="email-address"
          maxLength={60}
          error={errors.upi}
        />
      </Card>

      <Notice icon="shield-checkmark-outline">
        If these change shortly before a payout, our team calls you to check it was you before sending money.
      </Notice>
      <ErrorBanner message={errors.form ?? loadError ?? save.error} />
    </Screen>
  );
}
