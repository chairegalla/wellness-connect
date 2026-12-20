import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

type Refetch = (options: { cancelRefetch: boolean }) => unknown;

/** For a tab: it stays open in the background, while the hospital can change what it shows. */
export function useRefetchOnFocus(refetch: Refetch) {
  useFocusEffect(
    useCallback(() => {
      void refetch({ cancelRefetch: false });
    }, [refetch]),
  );
}
