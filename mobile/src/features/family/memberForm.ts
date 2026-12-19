import { RELATIONSHIPS } from '@wellness/contracts';
import { z } from 'zod';
import { isAdult, parseDate, personSchema, toFullMobile } from '@/features/auth/validation';
import type { NewMember } from './familyApi';

// Messages are translation keys.
export const memberSchema = personSchema
  .extend({
    relationship: z.enum(RELATIONSHIPS, 'details.genderRequired'),
    /** The 10 digits as typed, or empty. */
    mobile: z.string().refine((digits) => !digits || toFullMobile(digits), 'signIn.mobileInvalid'),
    isGuardian: z.boolean(),
  })
  .refine(({ isGuardian, dateOfBirth }) => isGuardian || !isChild(dateOfBirth), {
    path: ['isGuardian'],
    message: 'addMember.guardianRequired',
    // Checked even while other fields are still wrong, so that everything is marked at once.
    when: () => true,
  });

export type MemberValues = z.infer<typeof memberSchema>;

/** Whether a date as typed, DD/MM/YYYY, is the birth date of someone under 18. */
export function isChild(typedDate: string): boolean {
  const date = parseDate(typedDate);
  return date !== null && !isAdult(date);
}

export function toNewMember(values: MemberValues, guardianConsentVersion: string): NewMember {
  const { fullName, dateOfBirth, gender, relationship, mobile, branchId } = values;
  return {
    fullName: fullName.trim(),
    dateOfBirth: parseDate(dateOfBirth)!,
    gender,
    relationship,
    mobile: toFullMobile(mobile) ?? undefined,
    branchId,
    guardianConsentVersion: isChild(dateOfBirth) ? guardianConsentVersion : undefined,
  };
}
