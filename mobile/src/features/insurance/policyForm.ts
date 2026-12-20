import type { InsurancePolicy, PolicyFields } from '@wellness/contracts';
import { z } from 'zod';
import { parseDate } from '@/features/auth/validation';
import { hospitalDay } from '@/lib/dates';
import type { PickedFile } from '@/lib/pickFile';

/** As the backend checks it. */
const POLICY_NUMBER = /^[A-Za-z0-9][A-Za-z0-9/ .-]{3,49}$/;
const file = z.custom<PickedFile | null>();

/**
 * Messages are translation keys. For a policy that is already there, the number and the pictures of
 * the card can be left out: the app does not have them, and they then stay as they are.
 */
export const policySchema = (isNew: boolean) =>
  z
    .object({
      insurerId: z.string().min(1, 'editPolicy.insurerRequired'),
      policyNumber: z
        .string()
        .trim()
        .refine(
          (text) => (!isNew && !text) || POLICY_NUMBER.test(text),
          'editPolicy.policyNumberInvalid',
        ),
      holderName: z
        .string()
        .trim()
        .min(1, 'editPolicy.holderNameRequired')
        .max(200, 'editPolicy.tooLong'),
      validFrom: z.string().refine((text) => parseDate(text) !== null, 'editPolicy.dateInvalid'),
      validTo: z.string().refine((text) => parseDate(text) !== null, 'editPolicy.dateInvalid'),
      front: file.refine((picked) => !isNew || picked, 'editPolicy.cardRequired'),
      back: file.refine((picked) => !isNew || picked, 'editPolicy.cardRequired'),
    })
    .superRefine(({ validFrom, validTo }, context) => {
      const from = parseDate(validFrom);
      const to = parseDate(validTo);
      if (!from || !to) return;
      const message =
        to < from
          ? 'editPolicy.endsTooEarly'
          : to < hospitalDay(new Date())
            ? 'editPolicy.hasEnded'
            : null;
      if (message) context.addIssue({ code: 'custom', path: ['validTo'], message });
    });

export type PolicyValues = z.infer<ReturnType<typeof policySchema>>;

const typedDate = (isoDate: string) => isoDate.split('-').reverse().join('/');

export function toValues(policy: InsurancePolicy | undefined): PolicyValues {
  // After it has expired, only the dates of the new period are of use.
  const isExpired = policy?.status === 'expired';
  return {
    insurerId: policy?.insurer?.insurerId ?? '',
    policyNumber: '',
    holderName: policy?.holderName ?? '',
    validFrom: policy && !isExpired ? typedDate(policy.validFrom) : '',
    validTo: policy && !isExpired ? typedDate(policy.validTo) : '',
    front: null,
    back: null,
  };
}

/** Only what is different from the policy that is already there. */
export function toFields(
  values: PolicyValues,
  policy: InsurancePolicy | undefined,
): Partial<PolicyFields> {
  const fields: PolicyFields = {
    insurerId: values.insurerId,
    policyNumber: values.policyNumber.trim(),
    holderName: values.holderName.trim(),
    validFrom: parseDate(values.validFrom)!,
    validTo: parseDate(values.validTo)!,
  };
  if (!policy) return fields;
  const before = { ...policy, insurerId: policy.insurer?.insurerId, policyNumber: '' };
  return Object.fromEntries(
    Object.entries(fields).filter(([name, value]) => value !== before[name as keyof PolicyFields]),
  );
}
