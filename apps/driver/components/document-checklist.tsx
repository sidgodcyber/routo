import { BRAND, type ChecklistItem, KYC_DOCS, formatIndianDate } from '@routo/shared';
import { AppText, ListRow, StatusBadge } from '@routo/ui';
import { View } from 'react-native';
import { DOC_STATE } from '../lib/labels.ts';

function detailFor(item: ChecklistItem): string | undefined {
  const doc = item.document;
  if (item.state === 'rejected' && doc?.review_note) return `${BRAND.name} says: ${doc.review_note}`;
  if (item.state === 'expired' && doc?.expires_on) return `Expired on ${formatIndianDate(doc.expires_on)}. Upload the current one.`;
  if (doc?.expires_on) return `Valid until ${formatIndianDate(doc.expires_on)}`;
  if (item.state === 'missing') return KYC_DOCS[item.docType].selfie ? 'Tap to take it with the front camera' : 'Tap to take a photo or choose one';
  if (doc?.issued_on) return `Issued ${formatIndianDate(doc.issued_on)}`;
  return undefined;
}

/**
 * The required documents with where each stands. A document can be uploaded
 * again unless it is approved and still valid.
 */
export function DocumentChecklist({
  items,
  onUpload,
}: {
  items: readonly ChecklistItem[];
  onUpload: (item: ChecklistItem) => void;
}) {
  return (
    <View>
      {items.map((item) => {
        const badge = DOC_STATE[item.state];
        const canUpload = item.state !== 'approved';
        return (
          <ListRow
            key={item.docType}
            title={KYC_DOCS[item.docType].label}
            detail={detailFor(item)}
            right={<StatusBadge label={badge.label} tone={badge.tone} />}
            {...(canUpload && {
              onPress: () => onUpload(item),
              accessibilityHint: `Upload your ${KYC_DOCS[item.docType].label.toLowerCase()}`,
            })}
          />
        );
      })}
      {items.some((i) => i.state === 'pending') && (
        <AppText variant="small" tone="muted">
          You can replace a document that is waiting for review by uploading it again.
        </AppText>
      )}
    </View>
  );
}
