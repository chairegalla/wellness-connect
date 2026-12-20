import { deviceListSchema } from '@wellness/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiCommand, apiRequest } from '@/lib/api';

const PATH = '/v1/account/devices';
const KEY = ['devices'];

/** The devices that are signed in to the account, whichever profile is active. */
export function useDevices() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => apiRequest(PATH, deviceListSchema),
    // A patient who was told about a new sign-in has to see it.
    staleTime: 0,
  });
}

export function useSignOutDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiCommand(`${PATH}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    // Waits for the new list, so that the button does not come back for a moment.
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
