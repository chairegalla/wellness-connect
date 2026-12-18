import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { useHealth } from './useHealth';

let queryClient: QueryClient;

function createWrapper() {
  // A fresh client per test, with no retries and no cache timers left running after the test.
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function mockFetchResponse(status: number, body: unknown) {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as unknown as typeof fetch;
}

describe('useHealth', () => {
  afterEach(() => {
    queryClient.clear();
    jest.restoreAllMocks();
  });

  it('returns the validated health status', async () => {
    mockFetchResponse(200, { status: 'ok', uptimeSeconds: 42 });

    const { result } = await renderHook(() => useHealth(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ status: 'ok', uptimeSeconds: 42 });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/health$/),
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
  });

  it('fails when the response does not match the contract', async () => {
    mockFetchResponse(200, { status: 'broken' });

    const { result } = await renderHook(() => useHealth(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(ApiError);
  });

  it('fails when the server returns an error status', async () => {
    mockFetchResponse(503, {});

    const { result } = await renderHook(() => useHealth(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as ApiError).status).toBe(503);
  });
});
