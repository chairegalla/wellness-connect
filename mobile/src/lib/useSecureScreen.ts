import { useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useId } from 'react';

/**
 * For every screen with health records: no screenshots, and nothing to see in the app switcher.
 * Each screen has its own key, so that leaving one does not uncover the next.
 */
export function useSecureScreen() {
  const key = useId();
  useFocusEffect(
    useCallback(() => {
      void ScreenCapture.preventScreenCaptureAsync(key).catch(() => undefined);
      // Only iPhones need this. On Android the first call covers both.
      void ScreenCapture.enableAppSwitcherProtectionAsync().catch(() => undefined);
      return () => {
        void ScreenCapture.allowScreenCaptureAsync(key).catch(() => undefined);
      };
    }, [key]),
  );
}
