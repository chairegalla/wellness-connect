import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Choice } from '@/components/ui/Choice';
import { Body, Screen } from '@/components/ui/Screen';
import { appLanguages, useLanguageStore } from '@/i18n/language';

export default function LanguageScreen() {
  const { t } = useTranslation();
  const { choice, choose } = useLanguageStore();
  return (
    <Screen>
      <View accessibilityRole="radiogroup">
        <Choice
          kind="radio"
          label={t('language.device')}
          checked={choice === null}
          onPress={() => void choose(null)}
        />
        {appLanguages().map(({ code, name }) => (
          <Choice
            key={code}
            kind="radio"
            label={name}
            checked={choice === code}
            onPress={() => void choose(code)}
          />
        ))}
      </View>
      <Body muted>{t('language.documents')}</Body>
    </Screen>
  );
}
