import { problemReportSchema, type NewProblemReport } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { APP_VERSION } from '@/lib/config';
import { getDevice } from '@/lib/device';

export type ProblemChoice = Pick<NewProblemReport, 'topic' | 'kind'>;

/** Sends only what the patient chose, the app version and the kind of phone: no health data. */
export function useReportProblem(id: string) {
  return useMutation({
    mutationFn: async ({ topic, kind }: ProblemChoice) => {
      const { deviceModel, platform } = await getDevice();
      const body: NewProblemReport = {
        id,
        topic,
        kind,
        appVersion: APP_VERSION,
        deviceModel,
        platform,
      };
      return apiRequest('/v1/problem-reports', problemReportSchema, { method: 'POST', body });
    },
  });
}
