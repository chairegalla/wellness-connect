import { QueryClient } from '@tanstack/react-query';

/**
 * Server data is cached in memory only, never persisted to the device,
 * so no health data is left in storage (design decision 10).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        // Without a connection, say so at once instead of loading forever.
        networkMode: 'always',
        refetchOnReconnect: true,
      },
      mutations: { networkMode: 'always' },
    },
  });
}
