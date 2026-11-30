import { useProfileEditor } from '@routo/mobile';
import { ProfileFormScreen } from '@routo/ui';

export default function CompleteProfile() {
  return (
    <ProfileFormScreen
      {...useProfileEditor()}
      title="About you"
      intro="Drivers see your name on the passenger list. Your gender is used for the women-only seat preference."
      submitLabel="Continue"
    />
  );
}
