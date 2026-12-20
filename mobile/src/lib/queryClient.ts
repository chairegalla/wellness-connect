import { QueryClient } from '@tanstack/react-query';
import { errorCode } from './api';

/**
 * Server data is cached in memory only, never persisted to the device,
 * so no health data is left in storage (design decision 10).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Asking again for the PIN right after the patient said no would be a nuisance.
        retry: (count, error) => count < 1 && errorCode(error) !== 'STEP_UP_REQUIRED',
        // Without a connection, say so at once instead of loading forever.
        networkMode: 'always',
        refetchOnReconnect: true,
      },
      mutations: { networkMode: 'always' },
    },
  });
}
