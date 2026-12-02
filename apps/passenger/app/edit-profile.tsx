import { useProfileEditor } from '@routo/mobile';
import { BRAND } from '@routo/shared';
import { ProfileFormScreen } from '@routo/ui';
import { useRouter } from 'expo-router';

export default function EditProfile() {
  const router = useRouter();
  return (
    <ProfileFormScreen
      {...useProfileEditor({ onSaved: () => router.back() })}
      title="Edit profile"
      intro={`Changes apply to ${BRAND.name} and ${BRAND.partnerName}: it is one account.`}
      submitLabel="Save"
      onCancel={() => router.back()}
    />
  );
}
