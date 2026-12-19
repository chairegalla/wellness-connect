import '@/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { startMonitoring } from '@/lib/monitoring/monitoring';
import { createQueryClient } from '@/lib/queryClient';
import { useSessionStore } from '@/store/session';

// Before anything renders, so that a crash during startup is reported too.
startMonitoring();

export default function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  const status = useSessionStore((state) => state.status);
  const hasFoundRecord = useSessionStore((state) => state.foundRecord !== null);
  const isSignedIn = status === 'signedIn';

  useEffect(() => {
    void useSessionStore.getState().restore();
    // However a session ends, nothing fetched during it may stay in memory.
    return useSessionStore.subscribe((state, previous) => {
      if (previous.status === 'signedIn' && state.status === 'signedOut') queryClient.clear();
    });
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="dark" />
      {status === 'loading' ? null : (
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={isSignedIn && !hasFoundRecord}>
            <Stack.Screen name="(tabs)" />
          </Stack.Protected>
          <Stack.Protected guard={isSignedIn && hasFoundRecord}>
            <Stack.Screen name="record-found" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'signedOut'}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
        </Stack>
      )}
    </QueryClientProvider>
  );
}
