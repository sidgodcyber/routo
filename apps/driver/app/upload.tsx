import { uploadKycDocument, useAction, useSession } from '@routo/mobile';
import {
  BRAND,
  type DocumentFormErrors,
  KYC_DOCS,
  type KycDocType,
  indiaToday,
  kycDocTypeSchema,
  newKycFileId,
  parseDocumentForm,
} from '@routo/shared';
import { AppText, Button, Card, DateField, ErrorBanner, MessageScreen, Screen, Stack, TextField, colors, radius } from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { type PickResult, type PickedPhoto, choosePhoto, takePhoto } from '../lib/pick-photo.ts';

/** The calendar's year lists: a police certificate is recent, an expiry is ahead (a licence can run 20+ years). */
const THIS_YEAR = Number(indiaToday().slice(0, 4));

/** Uploads one document: `?docType=driving_licence`, plus `&vehicleId=…` for a vehicle's papers. */
export default function Upload() {
  const params = useLocalSearchParams<{ docType?: string; vehicleId?: string }>();
  const docType = kycDocTypeSchema.safeParse(params.docType);
  if (!docType.success) return <MessageScreen title="Nothing to upload" body="Go back and choose a document." />;
  return <UploadForm docType={docType.data} vehicleId={params.vehicleId ?? null} />;
}

function UploadForm({ docType, vehicleId }: { docType: KycDocType; vehicleId: string | null }) {
  const { client, userId } = useSession();
  const router = useRouter();
  const save = useAction();
  const info = KYC_DOCS[docType];

  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [docNumber, setDocNumber] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [errors, setErrors] = useState<DocumentFormErrors>({});

  const pickWith = (pick: () => Promise<PickResult>) => () => {
    setPickError(null);
    void pick().then((result) => {
      if (result.ok) setPhoto(result.photo);
      else if (result.message !== null) setPickError(result.message);
    });
  };

  const onSave = () => {
    if (userId === null) return;
    if (photo === null) {
      setPickError(info.selfie ? 'Take your photo first.' : 'Take a photo or choose one first.');
      return;
    }
    const parsed = parseDocumentForm(docType, { docNumber, expiresOn, issuedOn });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    void save
      .run(() =>
        uploadKycDocument(client, {
          userId,
          docType,
          vehicleId,
          fileId: newKycFileId(),
          file: { body: photo.body, contentType: photo.contentType },
          form: parsed.form,
        }).then(() => undefined),
      )
      .then((ok) => ok && router.back());
  };

  return (
    <Screen>
      <Stack gap="xs">
        <AppText variant="heading">{info.label}</AppText>
        <AppText tone="muted">{info.hint}</AppText>
      </Stack>

      <Card>
        {photo !== null && (
          <Image
            source={{ uri: photo.uri }}
            style={styles.preview}
            resizeMode="contain"
            accessibilityLabel={`Photo of your ${info.label.toLowerCase()}`}
          />
        )}
        <Button
          label={photo === null ? 'Take a photo' : 'Take it again'}
          variant={photo === null ? 'primary' : 'secondary'}
          onPress={pickWith(() => takePhoto(info.selfie))}
          disabled={save.busy}
        />
        {/* Your photo is taken there and then with the front camera, never picked from the gallery (D68). */}
        {!info.selfie && <Button label="Choose from your phone" variant="secondary" onPress={pickWith(choosePhoto)} disabled={save.busy} />}
        <ErrorBanner message={pickError} />
      </Card>

      {(info.numberLabel !== null || info.needsExpiry || info.needsIssueDate) && (
        <Card>
          {info.numberLabel !== null && (
            <TextField
              label={info.numberRequired ? info.numberLabel : `${info.numberLabel} (optional)`}
              value={docNumber}
              onChangeText={setDocNumber}
              autoCapitalize="characters"
              maxLength={40}
              error={errors.docNumber}
            />
          )}
          {info.needsIssueDate && (
            <DateField
              label="Issued on"
              value={issuedOn}
              onChangeText={setIssuedOn}
              error={errors.issuedOn}
              hint="The date printed on the certificate."
              years={{ from: THIS_YEAR - 5, to: THIS_YEAR }}
            />
          )}
          {info.needsExpiry && (
            <DateField
              label="Valid until"
              value={expiresOn}
              onChangeText={setExpiresOn}
              error={errors.expiresOn}
              hint="The expiry date printed on it."
              years={{ from: THIS_YEAR - 1, to: THIS_YEAR + 30 }}
            />
          )}
        </Card>
      )}

      <ErrorBanner message={save.error} />
      <Button label="Upload" onPress={onSave} busy={save.busy} disabled={photo === null} />
      <AppText variant="small" tone="muted" center>
        Only {BRAND.verificationTeam} can see your documents.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
});
