import '@/i18n';
import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, StyleSheet, View } from 'react-native';
import { useAppConfigStore } from '@/features/app-config/appConfigStore';
import { CrashScreen } from '@/components/CrashScreen';
import { WithOfflineBanner } from '@/components/OfflineBanner';
import { GateScreen } from '@/features/app-config/GateScreen';
import { LockScreen } from '@/features/lock/LockScreen';
import { useLockStore } from '@/features/lock/lockStore';
import { StepUpScreen } from '@/features/lock/StepUpScreen';
import { MedicineReminders } from '@/features/medicines/MedicineReminders';
import { stopReminders } from '@/features/medicines/refreshReminders';
import { useAppLanguage } from '@/i18n/language';
import { removeDocuments } from '@/lib/documents';
import { startMonitoring } from '@/lib/monitoring/monitoring';
import { watchNetwork } from '@/lib/network';
import { removeAllPicked } from '@/lib/pickFile';
import { createQueryClient } from '@/lib/queryClient';
import { useStepUpStore } from '@/lib/stepUp';
import { colors } from '@/lib/theme';
import { useSessionStore } from '@/store/session';

// Before anything renders, so that a crash during startup is reported too.
startMonitoring();

/** For a crash of the app around the screens, and for one of any single screen. */
export { CrashScreen as ErrorBoundary };
export const unstable_settings = { screenErrorBoundary: CrashScreen };

export default function RootLayout() {
  useAppLanguage();
  const { t } = useTranslation();
  const [queryClient] = useState(createQueryClient);
  const status = useSessionStore((state) => state.status);
  const hasFoundRecord = useSessionStore((state) => state.foundRecord !== null);
  const lockStatus = useLockStore((state) => state.status);
  const hasOpened = useLockStore((state) => state.hasOpened);
  const isCovered = useLockStore((state) => state.isCovered);

  const gate = useAppConfigStore((state) => state.gate);
  const isConfirming = useStepUpStore((state) => state.isAsking);

  const isSignedIn = status === 'signedIn';
  const isLocked = isSignedIn && lockStatus === 'locked';
  const needsSetup = lockStatus === 'setup';
  const isHidden = gate || isLocked || (isSignedIn && (isCovered || isConfirming));
  const isLoading = status === 'loading' || (isSignedIn && lockStatus === 'loading');

  useEffect(() => {
    const { restore, refresh } = useAppConfigStore.getState();
    void restore();
    void refresh();
    void useSessionStore.getState().restore();
    removeDocuments();
    removeAllPicked();
    const stopWatchingNetwork = watchNetwork();
    // However a session ends, nothing fetched during it may stay in memory.
    const stopWatching = useSessionStore.subscribe((state, previous) => {
      if (previous.status !== 'signedIn' || state.status !== 'signedOut') return;
      queryClient.clear();
      removeDocuments();
      removeAllPicked();
      void stopReminders();
    });
    const stopWatchingLock = useLockStore.subscribe((state, previous) => {
      if (previous.status === 'unlocked' && state.status === 'locked') removeDocuments();
    });
    const appState = AppState.addEventListener('change', (next) => {
      const { comeBack, leave } = useLockStore.getState();
      // What is on the screen is loaded again if it is old by now.
      focusManager.setFocused(next === 'active');
      if (next === 'active') {
        comeBack();
        void refresh();
      } else leave(next === 'background' ? 'background' : 'inactive');
    });
    return () => {
      stopWatching();
      stopWatchingNetwork();
      stopWatchingLock();
      appState.remove();
    };
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="dark" />
      {isLoading || (isLocked && !hasOpened) || gate === 'update' ? null : (
        // Hidden rather than removed, so that the patient returns to where they were.
        <View style={isHidden ? styles.hidden : styles.app}>
          <WithOfflineBanner>
            {/* Titles of up to 19 characters still fit when the text is at 200%. */}
            <Stack screenOptions={{ headerShown: false, headerBackButtonDisplayMode: 'minimal' }}>
              <Stack.Protected guard={isSignedIn && !hasFoundRecord && !needsSetup}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                  name="find-doctor"
                  options={{ headerShown: true, title: t('doctors.title') }}
                />
                <Stack.Screen
                  name="doctor"
                  options={{ headerShown: true, title: t('doctor.title') }}
                />
                <Stack.Screen
                  name="book"
                  options={{ headerShown: true, title: t('booking.title') }}
                />
                <Stack.Screen
                  name="appointment"
                  options={{ headerShown: true, title: t('appointments.one') }}
                />
                <Stack.Screen
                  name="video-visit"
                  options={{ headerShown: true, title: t('video.title') }}
                />
                <Stack.Screen
                  name="branches"
                  options={{ headerShown: true, title: t('branches.title') }}
                />
                <Stack.Screen
                  name="branch"
                  options={{ headerShown: true, title: t('branches.one') }}
                />
                <Stack.Screen
                  name="bills"
                  options={{ headerShown: true, title: t('bills.title') }}
                />
                <Stack.Screen name="bill" options={{ headerShown: true, title: t('bills.one') }} />
                <Stack.Screen
                  name="deposit"
                  options={{ headerShown: true, title: t('deposits.one') }}
                />
                <Stack.Screen
                  name="payment"
                  options={{ headerShown: true, title: t('payments.one') }}
                />
                <Stack.Screen
                  name="report"
                  options={{ headerShown: true, title: t('records.report') }}
                />
                <Stack.Screen
                  name="prescription"
                  options={{ headerShown: true, title: t('records.prescription') }}
                />
                <Stack.Screen
                  name="visit"
                  options={{ headerShown: true, title: t('records.visit') }}
                />
                <Stack.Screen
                  name="medicines"
                  options={{ headerShown: true, title: t('medicines.title') }}
                />
                <Stack.Screen
                  name="medicine"
                  options={{ headerShown: true, title: t('medicines.one') }}
                />
                <Stack.Screen
                  name="edit-medicine"
                  options={{ headerShown: true, title: t('editMedicine.title') }}
                />
                <Stack.Screen
                  name="notifications"
                  options={{ headerShown: true, title: t('inbox.title') }}
                />
                <Stack.Screen
                  name="notification-settings"
                  options={{ headerShown: true, title: t('headers.notificationSettings') }}
                />
                <Stack.Screen
                  name="edit-profile"
                  options={{ headerShown: true, title: t('editProfile.title') }}
                />
                <Stack.Screen
                  name="change-mobile"
                  options={{ headerShown: true, title: t('headers.changeMobile') }}
                />
                <Stack.Screen
                  name="switch-profile"
                  options={{
                    headerShown: true,
                    title: t('headers.switchProfile'),
                    presentation: 'modal',
                  }}
                />
                <Stack.Screen
                  name="family"
                  options={{ headerShown: true, title: t('family.title') }}
                />
                <Stack.Screen
                  name="add-family-member"
                  options={{ headerShown: true, title: t('addMember.title') }}
                />
                <Stack.Screen
                  name="adult-consent"
                  options={{ headerShown: true, title: t('headers.adultConsent') }}
                />
                <Stack.Screen
                  name="devices"
                  options={{ headerShown: true, title: t('devices.title') }}
                />
                <Stack.Screen
                  name="data-access"
                  options={{ headerShown: true, title: t('dataAccess.title') }}
                />
                <Stack.Screen name="cart" options={{ headerShown: true, title: t('cart.title') }} />
                <Stack.Screen
                  name="orders"
                  options={{ headerShown: true, title: t('headers.orders') }}
                />
                <Stack.Screen
                  name="order"
                  options={{ headerShown: true, title: t('order.title') }}
                />
                <Stack.Screen
                  name="insurance"
                  options={{ headerShown: true, title: t('insurance.title') }}
                />
                <Stack.Screen
                  name="policy"
                  options={{ headerShown: true, title: t('policy.title') }}
                />
                <Stack.Screen
                  name="edit-policy"
                  options={{ headerShown: true, title: t('editPolicy.title') }}
                />
                <Stack.Screen
                  name="claim"
                  options={{ headerShown: true, title: t('claim.title') }}
                />
                <Stack.Screen
                  name="language"
                  options={{ headerShown: true, title: t('language.title') }}
                />
                <Stack.Screen name="help" options={{ headerShown: true, title: t('help.title') }} />
                <Stack.Screen
                  name="report-problem"
                  options={{ headerShown: true, title: t('headers.reportProblem') }}
                />
                <Stack.Screen
                  name="grievance"
                  options={{ headerShown: true, title: t('headers.grievance') }}
                />
                <Stack.Screen
                  name="privacy"
                  options={{ headerShown: true, title: t('headers.privacy') }}
                />
                <Stack.Screen
                  name="download-data"
                  options={{ headerShown: true, title: t('downloadData.title') }}
                />
                <Stack.Screen
                  name="delete-account"
                  options={{ headerShown: true, title: t('deleteAccount.title') }}
                />
              </Stack.Protected>
              <Stack.Protected guard={isSignedIn && hasFoundRecord}>
                <Stack.Screen name="record-found" />
              </Stack.Protected>
              <Stack.Protected guard={isSignedIn && !hasFoundRecord && needsSetup}>
                <Stack.Screen name="lock-setup" />
              </Stack.Protected>
              <Stack.Protected guard={status === 'signedOut'}>
                <Stack.Screen name="(auth)" />
              </Stack.Protected>
            </Stack>
          </WithOfflineBanner>
        </View>
      )}
      {isSignedIn ? <MedicineReminders /> : null}
      {gate ? (
        <GateScreen gate={gate} />
      ) : isLocked ? (
        <LockScreen />
      ) : isConfirming ? (
        <StepUpScreen />
      ) : null}
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.background },
  hidden: { display: 'none' },
});
