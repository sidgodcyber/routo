/**
 * Rating the other side of a ride (D101), the same card in both apps: stars
 * and an optional comment while rating is open, the stars given afterwards.
 * It only draws; the app passes in what to save.
 */
import { formatIndianDate, indiaDate } from '@routo/shared';
import { useState } from 'react';
import { AppText, Button, Card, ErrorBanner, StarPicker, StarsGiven, TextField } from './components.tsx';

export interface RatingCardProps {
  /** "Rate your driver", "Rate Asha Rawat". */
  title: string;
  /** What the stars are for, in a line. */
  prompt: string;
  given: { stars: number; comment: string | null } | null;
  canRate: boolean;
  /** When rating closes, for the line under the button. */
  rateUntil: string | null;
  busy: boolean;
  error: string | null;
  onSubmit: (stars: number, comment: string) => void;
}

export function RatingCard({ title, prompt, given, canRate, rateUntil, busy, error, onSubmit }: RatingCardProps) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');

  if (given !== null) {
    return (
      <Card>
        <AppText variant="label">{title}</AppText>
        <StarsGiven stars={given.stars} />
        {given.comment !== null && <AppText tone="secondary">{given.comment}</AppText>}
        <AppText variant="small" tone="muted">
          Thank you. A rating cannot be changed once sent.
        </AppText>
      </Card>
    );
  }
  if (!canRate) return null;

  return (
    <Card>
      <AppText variant="heading">{title}</AppText>
      <AppText tone="secondary">{prompt}</AppText>
      <StarPicker value={stars} onChange={setStars} label="Your rating" />
      <TextField label="Comment (optional)" value={comment} onChangeText={setComment} maxLength={500} multiline />
      <ErrorBanner message={error} />
      <Button label="Send rating" onPress={() => onSubmit(stars, comment)} busy={busy} disabled={stars === 0} />
      {rateUntil !== null && (
        <AppText variant="small" tone="muted">
          You can rate until {formatIndianDate(indiaDate(new Date(rateUntil)))}.
        </AppText>
      )}
    </Card>
  );
}
