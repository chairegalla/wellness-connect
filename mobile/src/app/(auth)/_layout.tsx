import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

// Where signed-out patients start. Without this the router would pick another of these screens.
export const unstable_settings = { anchor: 'sign-in' };

export default function AuthLayout() {
  const { t } = useTranslation();
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      <Stack.Screen name="verify" options={{ title: t('verify.title') }} />
      <Stack.Screen name="details" options={{ title: t('details.title') }} />
      <Stack.Screen name="consent" options={{ title: t('consent.title') }} />
    </Stack>
  );
}
