import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Screen } from '@/components/ui/Screen';
import { describeMember } from '@/features/family/describe';
import { useFamily } from '@/features/family/familyApi';
import { useSessionStore, type ActiveMember } from '@/store/session';

export default function SwitchProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const family = useFamily();
  const activeId = useSessionStore((state) => state.activeMember?.id);

  const choose = (member: ActiveMember | null) => {
    useSessionStore.getState().setActiveMember(member);
    router.back();
  };

  return (
    <Screen>
      <Choice
        kind="radio"
        label={t('family.you')}
        checked={!activeId}
        onPress={() => choose(null)}
      />
      {family.data ? null : <QueryStatus query={family} />}
      {family.data?.members.map((member) => (
        <Choice
          key={member.id}
          kind="radio"
          label={member.fullName}
          description={describeMember(t, member)}
          checked={member.id === activeId}
          onPress={() => choose(member)}
        />
      ))}
      <Button
        variant="secondary"
        label={t('family.manage')}
        onPress={() => router.replace('/family')}
      />
    </Screen>
  );
}
