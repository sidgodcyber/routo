import { type Earnings as EarningsData, fetchEarnings, fetchPayoutAccount, friendlyError, useSession } from '@routo/mobile';
import {
  type PayoutAccount,
  PAYOUT_STATUS_LABEL,
  type PayoutStatus,
  formatINR,
  formatIndiaDateTime,
  formatIndianDate,
  groupEarnings,
  indiaDate,
  payoutAccountSummary,
} from '@routo/shared';
import { AppText, type BadgeTone, Card, ErrorBanner, ListRow, LoadingScreen, Notice, Screen, SectionHeader, StatusBadge, ValueRow } from '@routo/ui';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

const PAYOUT_TONE: Record<PayoutStatus, BadgeTone> = { pending: 'waiting', paid: 'good', failed: 'bad', cancelled: 'neutral' };

/** What the driver is owed, payouts on their way and paid, and every fare and deduction by trip (rule 9, D99, D100). */
export default function Earnings() {
  const { client, userId, serverIsLocal } = useSession();
  const router = useRouter();
  const [data, setData] = useState<{ earnings: EarningsData; account: PayoutAccount | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (userId === null) return;
      let live = true;
      Promise.all([fetchEarnings(client), fetchPayoutAccount(client, userId)])
        .then(([earnings, account]) => {
          if (!live) return;
          setData({ earnings, account });
          setError(null);
        })
        .catch((e: unknown) => live && setError(friendlyError(e, { serverIsLocal })));
      return () => {
        live = false;
      };
    }, [client, userId, serverIsLocal]),
  );

  if (data === null) {
    if (error === null) return <LoadingScreen />;
    return (
      <Screen>
        <AppText variant="title">Earnings</AppText>
        <ErrorBanner message={error} />
      </Screen>
    );
  }

  const { earnings, account } = data;
  const groups = groupEarnings(earnings.entries);
  const owesUs = earnings.unsettled_paise < 0;
  const destination = payoutAccountSummary(account);

  return (
    <Screen>
      <AppText variant="title">Earnings</AppText>
      <ErrorBanner message={error} />

      <Card>
        <AppText variant="small" tone="muted">
          {owesUs ? 'To come off your next fares' : 'In your next weekly payout'}
        </AppText>
        <AppText variant="display">{formatINR(Math.abs(earnings.unsettled_paise))}</AppText>
        <AppText variant="small" tone="secondary">
          {owesUs
            ? 'Deductions are more than you earned so far. They come off later fares; nothing is taken from your bank.'
            : 'You are paid every week for Monday to Sunday: fares, less commission and any deductions.'}
        </AppText>
        {earnings.pending_paise > 0 && <ValueRow label="On its way to you" value={formatINR(earnings.pending_paise)} />}
        <ValueRow label="Paid to you so far" value={formatINR(earnings.paid_total_paise)} />
      </Card>

      <Card>
        <ListRow
          icon="card-outline"
          title="Where we pay you"
          detail={destination ?? 'Add your bank account or UPI ID'}
          onPress={() => router.push('/payout-account' as Href)}
        />
      </Card>
      {destination === null && <Notice icon="alert-circle-outline">Add your bank or UPI details so your payouts can be sent.</Notice>}

      {earnings.payouts.length > 0 && (
        <>
          <SectionHeader title="Payouts" />
          <Card>
            {earnings.payouts.map((p) => (
              <ListRow
                key={p.id}
                title={`${formatINR(p.amount_paise)} for ${formatIndianDate(p.period_start)} to ${formatIndianDate(p.period_end)}`}
                detail={
                  p.status === 'paid'
                    ? `Sent ${p.paid_at === null ? '' : formatIndiaDateTime(new Date(p.paid_at))} · reference ${p.bank_reference ?? ''}`
                    : p.status === 'pending'
                      ? 'Being sent to your account'
                      : `${p.note ?? ''} It will be in a later payout.`.trim()
                }
                right={<StatusBadge label={PAYOUT_STATUS_LABEL[p.status]} tone={PAYOUT_TONE[p.status]} />}
              />
            ))}
          </Card>
        </>
      )}

      <SectionHeader title="Trips and deductions" />
      {groups.length === 0 ? (
        <Card soft>
          <AppText tone="secondary">Your fares appear here when you end a trip.</AppText>
        </Card>
      ) : (
        groups.map((g) => (
          <Card key={g.key}>
            <AppText variant="label">{g.title}</AppText>
            <AppText variant="small" tone="muted">
              {formatIndianDate(indiaDate(new Date(g.at)))}
            </AppText>
            {g.lines.map((line, i) => (
              <View key={`${line.label}-${i}`}>
                <ValueRow label={line.label} value={formatINR(line.amount_paise)} />
                {line.note !== null && (
                  <AppText variant="small" tone="secondary">
                    {line.note}
                  </AppText>
                )}
              </View>
            ))}
            {g.lines.length > 1 && <ValueRow label="You earn" value={formatINR(g.net_paise)} strong />}
          </Card>
        ))
      )}
    </Screen>
  );
}
