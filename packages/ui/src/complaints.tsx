/**
 * Complaint screens for both apps (D102): reporting a problem about a
 * booking, and the person's complaints with where each stands. They only
 * draw; each app passes in its data and what to do.
 */
import {
  COMPLAINT_CATEGORY_LABEL,
  COMPLAINT_STATUS_LABEL,
  type ComplaintCategory,
  type ComplaintFormErrors,
  type ComplaintStatus,
  checkComplaint,
  formatIndiaDateTime,
  formatIndianDate,
  indiaDate,
  isUrgentCategory,
} from '@routo/shared';
import { useState } from 'react';
import {
  AppText,
  type BadgeTone,
  BottomBar,
  Button,
  Card,
  ChoiceChips,
  ErrorBanner,
  Notice,
  Screen,
  StatusBadge,
  TextField,
} from './components.tsx';

export function ComplaintFormScreen({
  about,
  categories,
  busy,
  error,
  onSubmit,
  onSos,
}: {
  /** What the complaint is about: "Booking RT7K3M9Q, Haldwani to Delhi, 3 Dec". */
  about: string;
  categories: readonly ComplaintCategory[];
  busy: boolean;
  error: string | null;
  onSubmit: (category: ComplaintCategory, description: string) => void;
  /** Doorway only: SOS for someone in danger now. */
  onSos?: () => void;
}) {
  const [category, setCategory] = useState<ComplaintCategory | undefined>(undefined);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<ComplaintFormErrors>({});

  const send = () => {
    const found = checkComplaint(category, description);
    setErrors(found);
    if (category !== undefined && Object.keys(found).length === 0) onSubmit(category, description.trim());
  };

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Send" onPress={send} busy={busy} />
        </BottomBar>
      }
    >
      <AppText tone="secondary">{about}</AppText>
      <Card>
        <ChoiceChips<ComplaintCategory>
          label="What is it about?"
          options={categories.map((c) => ({ value: c, label: COMPLAINT_CATEGORY_LABEL[c] }))}
          selected={category}
          onSelect={setCategory}
          error={errors.category}
        />
        <TextField
          label="What happened"
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={2000}
          error={errors.description}
          hint="When and where, and what you would like us to do."
        />
      </Card>
      {isUrgentCategory(category) && (
        <Notice icon="alert-circle-outline">
          {onSos === undefined
            ? 'If anyone is in danger now, call 112 first. Then tell us here.'
            : 'If you are in danger now, use SOS or call 112. A complaint is read within 48 hours, not at once.'}
        </Notice>
      )}
      {isUrgentCategory(category) && onSos !== undefined && <Button label="SOS" variant="secondary" onPress={onSos} />}
      <AppText variant="small" tone="muted">
        Our team replies within 48 hours. You can follow it under Profile, Your complaints.
      </AppText>
      <ErrorBanner message={error} />
    </Screen>
  );
}

export interface ComplaintListItem {
  id: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  created_at: string;
  respond_by: string;
  resolution: string | null;
  booking_code: string | null;
  trip_label: string | null;
  departure_at: string | null;
}

const STATUS_TONE: Record<ComplaintStatus, BadgeTone> = { open: 'waiting', in_review: 'waiting', resolved: 'good', rejected: 'neutral' };

/** The person's complaints, newest first, each with where it stands and the decision once closed. */
export function ComplaintList({ items }: { items: readonly ComplaintListItem[] }) {
  if (items.length === 0) {
    return (
      <Card soft>
        <AppText tone="secondary">You have not reported a problem. To report one, open the booking or trip it is about.</AppText>
      </Card>
    );
  }
  return (
    <>
      {items.map((c) => {
        const closed = c.status === 'resolved' || c.status === 'rejected';
        return (
          <Card key={c.id}>
            <AppText variant="label">{COMPLAINT_CATEGORY_LABEL[c.category]}</AppText>
            <StatusBadge label={COMPLAINT_STATUS_LABEL[c.status]} tone={STATUS_TONE[c.status]} />
            {c.trip_label !== null && (
              <AppText variant="small" tone="muted">
                {c.trip_label}
                {c.departure_at === null ? '' : `, ${formatIndianDate(indiaDate(new Date(c.departure_at)))}`}
                {c.booking_code === null ? '' : ` · booking ${c.booking_code}`}
              </AppText>
            )}
            <AppText tone="secondary">{c.description}</AppText>
            {closed ? (
              <AppText>{c.resolution ?? 'Closed.'}</AppText>
            ) : (
              <AppText variant="small" tone="muted">
                Sent {formatIndiaDateTime(new Date(c.created_at))}. We reply by {formatIndiaDateTime(new Date(c.respond_by))}.
              </AppText>
            )}
          </Card>
        );
      })}
    </>
  );
}
