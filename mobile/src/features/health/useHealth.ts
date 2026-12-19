import { healthStatusSchema } from '@wellness/contracts';
import { useQuery } from '@tanstack/react-query';
import { publicRequest } from '@/lib/api';

export const healthQueryKey = ['health'] as const;

/** Reports whether the backend API is reachable. */
export function useHealth() {
  return useQuery({
    queryKey: healthQueryKey,
    queryFn: () => publicRequest('/health', healthStatusSchema),
  });
}
