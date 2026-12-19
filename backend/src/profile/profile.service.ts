import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, Profile } from '../generated/prisma/client.js';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const shortText = z.string().trim().min(1).max(100);

/**
 * What a patient can change. Fields that are left out stay as they are, and `null` clears one.
 * Name, date of birth and gender belong to the hospital record, so they cannot be changed here.
 */
export const profileUpdateSchema = z.strictObject({
  email: z.email().max(254).nullable().optional(),
  address: z.string().trim().min(1).max(500).nullable().optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).nullable().optional(),
  allergies: z.array(shortText).max(50).transform(withoutRepeats).optional(),
  emergencyContact: z
    .strictObject({
      name: shortText,
      /** Any country: a relative may live abroad. */
      mobile: z.e164(),
      relationship: shortText,
    })
    .nullable()
    .optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

export interface ProfileView {
  id: string;
  hisPatientId: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  mobile: string | null;
  email: string | null;
  address: string | null;
  bloodGroup: string | null;
  allergies: string[];
  emergencyContact: { name: string; mobile: string; relationship: string } | null;
}

/** "Penicillin" and "penicillin" are the same allergy; the first spelling is kept. */
function withoutRepeats(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The account holder's own profile. */
@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(accountId: string): Promise<ProfileView> {
    return view(await this.findOwn(accountId));
  }

  async update(accountId: string, update: ProfileUpdate, info: RequestInfo): Promise<ProfileView> {
    const { id } = await this.findOwn(accountId);
    const { emergencyContact, ...fields } = update;
    const data: Prisma.ProfileUpdateInput = { ...fields };
    if (emergencyContact !== undefined) {
      data.emergencyContactName = emergencyContact?.name ?? null;
      data.emergencyContactMobile = emergencyContact?.mobile ?? null;
      data.emergencyContactRelationship = emergencyContact?.relationship ?? null;
    }
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.profile.update({ where: { id }, data });
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'profile.updated',
          profileId: id,
          // The names of the fields only: their values are health and personal data.
          metadata: { fields: Object.keys(update).sort().join(',') },
          ...info,
        },
        tx,
      );
      return view(saved);
    });
  }

  private async findOwn(accountId: string): Promise<Profile> {
    const link = await this.prisma.profileLink.findFirstOrThrow({
      where: { accountId, relationship: 'SELF', endedAt: null },
      include: { profile: true },
    });
    return link.profile;
  }
}

function view(profile: Profile): ProfileView {
  const {
    emergencyContactName: name,
    emergencyContactMobile: mobile,
    emergencyContactRelationship: relationship,
  } = profile;
  return {
    id: profile.id,
    hisPatientId: profile.hisPatientId,
    fullName: profile.fullName,
    dateOfBirth: profile.dateOfBirth.toISOString().slice(0, 10),
    gender: profile.gender.toLowerCase(),
    mobile: profile.mobile,
    email: profile.email,
    address: profile.address,
    bloodGroup: profile.bloodGroup,
    allergies: profile.allergies,
    emergencyContact: name && mobile && relationship ? { name, mobile, relationship } : null,
  };
}
