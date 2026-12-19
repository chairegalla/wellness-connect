import { doctorProfileSchema, doctorSearchResultSchema } from '@wellness/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { toSearch, type Filters } from './filters';

/** The last results stay on screen while the next ones load. */
export function useDoctorSearch(text: string, filters: Filters) {
  const search = toSearch(text, filters);
  return useQuery({
    queryKey: ['doctors', 'search', search],
    queryFn: () =>
      apiRequest('/v1/doctors/search', doctorSearchResultSchema, { method: 'POST', body: search }),
    placeholderData: keepPreviousData,
  });
}

export function useDoctor(doctorId: string) {
  return useQuery({
    queryKey: ['doctors', 'profile', doctorId],
    queryFn: () => apiRequest(`/v1/doctors/${encodeURIComponent(doctorId)}`, doctorProfileSchema),
  });
}
