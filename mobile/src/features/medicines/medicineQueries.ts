import { doseListSchema, medicationListSchema } from '@wellness/contracts';
import { queryOptions } from '@tanstack/react-query';
import { profileKey } from '@/features/profile/profileQuery';
import { apiRequest } from '@/lib/api';

export const MEDICATIONS_PATH = '/v1/medications';
export const DOSES_PATH = `${MEDICATIONS_PATH}/doses`;

export const medicinesQuery = (profileId: string) =>
  queryOptions({
    queryKey: profileKey(profileId, 'medicines'),
    queryFn: () => apiRequest(MEDICATIONS_PATH, medicationListSchema, { profileId }),
  });

/** What was answered in the last 30 days, on any phone. */
export const dosesQuery = (profileId: string) =>
  queryOptions({
    queryKey: profileKey(profileId, 'doses'),
    queryFn: () => apiRequest(DOSES_PATH, doseListSchema, { profileId }),
  });
