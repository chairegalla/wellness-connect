import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/** For a screen that covers the app: the back button would act on the hidden screen behind it. */
export function useLeaveOnBack() {
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => listener.remove();
  }, []);
}
