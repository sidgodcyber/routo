import { BRAND } from '@routo/shared';
import { useProfileEditor } from '@routo/mobile';
import { ProfileFormScreen } from '@routo/ui';
import { useRouter } from 'expo-router';

export default function EditProfile() {
  const router = useRouter();
  return (
    <ProfileFormScreen
      {...useProfileEditor({ onSaved: () => router.back() })}
      title="Edit profile"
      intro={`Changes apply to ${BRAND.partnerName} and ${BRAND.name}: it is one account.`}
      submitLabel="Save"
      onCancel={() => router.back()}
    />
  );
}
