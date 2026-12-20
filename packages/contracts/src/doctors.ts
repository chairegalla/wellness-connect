import { z } from 'zod';
import { branchSchema } from './branches';

export const CONSULTATION_MODES = ['in-person', 'video'] as const;

export const consultationModeSchema = z.enum(CONSULTATION_MODES);

export const slotSchema = z.object({
  slotId: z.string(),
  branchId: z.string(),
  mode: consultationModeSchema,
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
});

const doctorSchema = z.object({
  doctorId: z.string(),
  name: z.string(),
  photoUrl: z.string().nullable(),
  gender: z.enum(['female', 'male', 'other']),
  specialty: z.string(),
  qualifications: z.array(z.string()),
  experienceYears: z.number().nullable(),
  languages: z.array(z.string()),
  /** One for each branch and consultation type the doctor offers. */
  fees: z.array(
    z.object({ branchId: z.string(), mode: consultationModeSchema, amountPaise: z.number() }),
  ),
});

/** Response of POST /v1/doctors/search. */
export const doctorSearchResultSchema = z.object({
  doctors: z.array(
    doctorSchema.extend({
      branches: z.array(branchSchema.pick({ branchId: true, name: true, city: true })),
      /** The earliest free slot that fits the filters. Null if there is none in 14 days. */
      nextSlot: slotSchema.nullable(),
    }),
  ),
  /** Other specialties to try. Filled only when no doctor was found. */
  suggestions: z.array(z.object({ specialty: z.string(), doctorCount: z.number() })),
  /** False when the other filters have to be cleared before a suggestion shows anyone. */
  suggestionsFitFilters: z.boolean(),
  options: z.object({ specialties: z.array(z.string()), languages: z.array(z.string()) }),
});

/** Response of GET /v1/doctors/:doctorId, with the free slots of the next 14 days. */
export const doctorProfileSchema = doctorSchema.extend({
  branches: z.array(branchSchema),
  slots: z.array(slotSchema),
});

/** Body of POST /v1/doctors/search. Both fee limits are inclusive. */
export interface DoctorSearch {
  text?: string;
  branchId?: string;
  specialty?: string;
  mode?: ConsultationMode;
  language?: string;
  gender?: 'female' | 'male' | 'other';
  minFeePaise?: number;
  maxFeePaise?: number;
}

export type ConsultationMode = z.infer<typeof consultationModeSchema>;
export type DoctorSearchResult = z.infer<typeof doctorSearchResultSchema>;
export type DoctorProfile = z.infer<typeof doctorProfileSchema>;
