import {
  prescriptionListSchema,
  prescriptionSchema,
  reportListSchema,
  reportSchema,
  visitListSchema,
  visitSchema,
} from '@wellness/contracts';
import { useActiveProfileQuery } from '@/features/profile/profileQuery';

const REPORTS = '/v1/reports';
const PRESCRIPTIONS = '/v1/prescriptions';
const VISITS = '/v1/visits';
const one = (path: string, id: string) => `${path}/${encodeURIComponent(id)}`;

export const useReports = () => useActiveProfileQuery('reports', REPORTS, reportListSchema);
export const useReport = (id: string) =>
  useActiveProfileQuery(`report ${id}`, one(REPORTS, id), reportSchema);
export const reportFile = (id: string) => `${one(REPORTS, id)}/pdf`;

export const usePrescriptions = () =>
  useActiveProfileQuery('prescriptions', PRESCRIPTIONS, prescriptionListSchema);
export const usePrescription = (id: string) =>
  useActiveProfileQuery(`prescription ${id}`, one(PRESCRIPTIONS, id), prescriptionSchema);
export const prescriptionFile = (id: string) => `${one(PRESCRIPTIONS, id)}/pdf`;

export const useVisits = () => useActiveProfileQuery('visits', VISITS, visitListSchema);
export const useVisit = (id: string) =>
  useActiveProfileQuery(`visit ${id}`, one(VISITS, id), visitSchema);
export const dischargeFile = (id: string) => `${one(VISITS, id)}/discharge-summary`;
export const claimFile = (id: string) => `${one(VISITS, id)}/claim-documents`;
