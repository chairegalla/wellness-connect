import { BLOOD_GROUPS, type Profile, type ProfileUpdate } from '@wellness/contracts';
import { z } from 'zod';
import { toFullMobile } from '@/features/auth/validation';

const MAX_ALLERGIES = 50;

/** Returns a number with its country code, or null. A relative may have a number abroad. */
export function parseContactMobile(input: string): string | null {
  const compact = input.replace(/[^\d+]/g, '').replace(/^00/, '+');
  if (!compact.startsWith('+')) return toFullMobile(compact.replace(/^0/, ''));
  return z.e164().safeParse(compact).data ?? null;
}

/** Adds an allergy, unless it is empty or already there with other capital letters. */
export function addAllergy(allergies: string[], added: string): string[] {
  const name = added.trim();
  const isKnown = allergies.some((allergy) => allergy.toLowerCase() === name.toLowerCase());
  return name && !isKnown ? [...allergies, name] : allergies;
}

// Messages are translation keys.
export const editSchema = z
  .object({
    email: z
      .string()
      .trim()
      .refine((email) => !email || z.email().safeParse(email).success, 'editProfile.emailInvalid'),
    address: z.string(),
    bloodGroup: z.enum([...BLOOD_GROUPS, 'unknown']),
    allergies: z.array(z.string()),
    /** Typed but not added yet. It is saved too, so that an allergy is never lost. */
    newAllergy: z.string(),
    contactName: z.string(),
    contactMobile: z.string(),
    contactRelationship: z.string(),
  })
  .superRefine((values, context) => {
    const fail = (path: keyof typeof values, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    if (addAllergy(values.allergies, values.newAllergy).length > MAX_ALLERGIES) {
      fail('newAllergy', 'editProfile.tooManyAllergies');
    }
    const contact = ['contactName', 'contactMobile', 'contactRelationship'] as const;
    const empty = contact.filter((field) => !values[field].trim());
    if (empty.length === contact.length) return;
    empty.forEach((field) => fail(field, 'editProfile.contactIncomplete'));
    if (values.contactMobile.trim() && !parseContactMobile(values.contactMobile)) {
      fail('contactMobile', 'editProfile.contactMobileInvalid');
    }
  });
export type EditValues = z.infer<typeof editSchema>;

export function toEditValues(profile: Profile): EditValues {
  return {
    email: profile.email ?? '',
    address: profile.address ?? '',
    bloodGroup: profile.bloodGroup ?? 'unknown',
    allergies: profile.allergies,
    newAllergy: '',
    contactName: profile.emergencyContact?.name ?? '',
    contactMobile: profile.emergencyContact?.mobile ?? '',
    contactRelationship: profile.emergencyContact?.relationship ?? '',
  };
}

/** Only what the patient changed, so that a change made on another phone is not undone. */
export function toUpdate(profile: Profile, values: EditValues): ProfileUpdate {
  const name = values.contactName.trim();
  const mobile = parseContactMobile(values.contactMobile);
  const relationship = values.contactRelationship.trim();
  const edited: Required<ProfileUpdate> = {
    email: values.email || null,
    address: values.address.trim() || null,
    bloodGroup: values.bloodGroup === 'unknown' ? null : values.bloodGroup,
    allergies: addAllergy(values.allergies, values.newAllergy),
    emergencyContact: name && mobile && relationship ? { name, mobile, relationship } : null,
  };
  const before = profile.emergencyContact;
  const after = edited.emergencyContact;
  const isSame: Record<keyof ProfileUpdate, boolean> = {
    email: edited.email === profile.email,
    address: edited.address === profile.address,
    bloodGroup: edited.bloodGroup === profile.bloodGroup,
    allergies: edited.allergies.join('\n') === profile.allergies.join('\n'),
    emergencyContact:
      before?.name === after?.name &&
      before?.mobile === after?.mobile &&
      before?.relationship === after?.relationship,
  };
  return Object.fromEntries(
    Object.entries(edited).filter(([field]) => !isSame[field as keyof ProfileUpdate]),
  );
}
