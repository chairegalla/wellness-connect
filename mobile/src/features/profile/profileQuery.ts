import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';

/** The start of every cache key that holds one person's data. */
export function profileKey(profileId: string | null | undefined, ...rest: string[]) {
  return ['profile', profileId, ...rest];
}

/**
 * Loads data about the active profile. Use it for every screen about one person: the profile is
 * part of the cache key and of the request, so switching can never show someone else's data.
 */
export function useActiveProfileQuery<Schema extends z.ZodType>(
  name: string,
  path: string,
  schema: Schema,
) {
  return useProfileQuery(
    useSessionStore((state) => state.activeProfileId),
    name,
    path,
    schema,
  );
}

export function useProfileQuery<Schema extends z.ZodType>(
  profileId: string | null | undefined,
  name: string,
  path: string,
  schema: Schema,
) {
  return useQuery({
    queryKey: profileKey(profileId, name),
    queryFn: () => apiRequest(path, schema, { profileId: profileId! }),
    enabled: Boolean(profileId),
  });
}
