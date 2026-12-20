import { PUSH_CATEGORIES, type PushPreferences } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import {
  usePushPreferences,
  useSetPushPreference,
} from '@/features/notifications/notificationsApi';
import { useConsents, useSetPromotions } from '@/features/privacy/privacyApi';

type Category = keyof PushPreferences;

export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const preferences = usePushPreferences();
  const consents = useConsents();
  const missing = preferences.data ? consents : preferences;
  const hasConsent = consents.data?.some(
    ({ type, withdrawnAt }) => type === 'PROMOTIONS' && withdrawnAt === null,
  );
  return (
    <Screen>
      <Body muted>{t('inbox.settingsIntro')}</Body>
      {preferences.data && consents.data ? (
        <View>
          {PUSH_CATEGORIES.map((category) => (
            <Setting
              key={category}
              category={category}
              isOn={preferences.data[category] && (category !== 'promotions' || !!hasConsent)}
            />
          ))}
        </View>
      ) : (
        <QueryStatus query={missing} />
      )}
      <Body muted>{t('inbox.security')}</Body>
    </Screen>
  );
}

function Setting({ category, isOn }: { category: Category; isOn: boolean }) {
  const { t } = useTranslation();
  const isPromotions = category === 'promotions';
  const save = useSetPushPreference();
  const consent = useSetPromotions();
  const change = useMutation({
    mutationFn: async (on: boolean) => {
      // Offers also need the patient's consent, which the note below the name asks for.
      if (isPromotions && on) await consent.mutateAsync(true);
      await save.mutateAsync({ [category]: on });
    },
  });
  return (
    <>
      <Choice
        kind="checkbox"
        label={t(`inbox.categories.${category}`)}
        description={isPromotions ? t('inbox.promotionsNote') : undefined}
        checked={change.isPending ? change.variables : isOn}
        onPress={() => {
          if (!change.isPending) change.mutate(!isOn);
        }}
      />
      {change.error ? <Notice tone="danger" text={errorText(t, change.error)} /> : null}
    </>
  );
}
