import { Injectable } from '@nestjs/common';
import { isAdult } from '../config/age.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Consent, Profile } from '../generated/prisma/client.js';
import { InsurancePort } from '../integrations/ports/insurance.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { amountOf, currentSubstitution, WITH_ITEMS } from '../pharmacy/order-amounts.js';
import type { ExportContent, ExportSection } from './export-archive.js';

/**
 * Gathers the personal data the app holds about a patient and their dependants: family members who
 * are under 18 or have no mobile number of their own. Other adults can ask for their own copy.
 */
@Injectable()
export class ExportContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
    private readonly insurance: InsurancePort,
  ) {}

  async gather(accountId: string): Promise<ExportContent> {
    const account = await this.prisma.account.findUniqueOrThrow({
      where: { id: accountId },
      include: {
        consents: { include: { profile: true }, orderBy: { grantedAt: 'asc' } },
        paymentAttempts: {
          include: { profile: true, refunds: true },
          orderBy: { createdAt: 'asc' },
        },
        profileLinks: {
          where: { endedAt: null },
          include: {
            profile: {
              include: {
                medications: {
                  include: { doseLogs: { orderBy: { scheduledAt: 'asc' } } },
                  orderBy: { createdAt: 'asc' },
                },
                insurancePolicies: { orderBy: { createdAt: 'asc' } },
                pharmacyOrders: { include: WITH_ITEMS, orderBy: { createdAt: 'asc' } },
                prescriptionUploads: { orderBy: { createdAt: 'asc' } },
                videoVisits: { orderBy: { startsAt: 'asc' } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    const people = account.profileLinks
      .filter(({ relationship, profile }) => relationship === 'SELF' || isDependant(profile))
      .map(({ relationship, profile }) => ({ relationship, ...profile }));
    const branches = new Map(
      (await this.scheduling.listBranches()).map(({ branchId, name }) => [branchId, name]),
    );
    const insurers = new Map(
      (await this.insurance.listInsurers()).map(({ insurerId, name }) => [insurerId, name]),
    );

    const sections: ExportSection[] = [
      {
        title: 'Account',
        rows: [
          {
            'Mobile number': account.mobile,
            Language: account.language,
            Created: account.createdAt.toISOString(),
          },
        ],
      },
      { title: 'Consents', rows: account.consents.map(consentRow) },
    ];
    for (const person of people) {
      const { fullName, medications, insurancePolicies } = person;
      const { pharmacyOrders, prescriptionUploads, videoVisits } = person;
      sections.push(
        { title: `${fullName}: details`, rows: [detailsRow(person)] },
        {
          title: `${fullName}: appointments`,
          rows: await this.appointmentRows(person.hisPatientId, branches),
        },
        {
          title: `${fullName}: video consultations`,
          rows: videoVisits.map((visit) => ({
            'Booking ID': visit.appointmentId,
            Time: visit.startsAt.toISOString(),
            'Patient joined': visit.patientJoinedAt?.toISOString() ?? null,
            'Doctor joined': visit.doctorJoinedAt?.toISOString() ?? null,
            'Identity confirmed': visit.identityConfirmedAt?.toISOString() ?? null,
            'Missed by the doctor': visit.doctorMissedAt ? 'Yes' : 'No',
            'Notes saved': visit.outcomeSavedAt?.toISOString() ?? null,
          })),
        },
        {
          title: `${fullName}: medicines`,
          rows: medications.map((medicine) => ({
            Medicine: medicine.name,
            Dosage: medicine.dosage,
            Frequency: medicine.frequency,
            'Reminder times': medicine.doseTimes.join(', '),
            Instructions: medicine.instructions,
            Start: isoDay(medicine.startDate),
            End: medicine.endDate && isoDay(medicine.endDate),
            'Units left': medicine.unitsRemaining?.toString() ?? null,
            Removed: medicine.removedAt?.toISOString() ?? null,
          })),
        },
        {
          title: `${fullName}: doses`,
          rows: medications.flatMap(({ name, doseLogs }) =>
            doseLogs.map(({ scheduledAt, status }) => ({
              Medicine: name,
              Due: scheduledAt.toISOString(),
              Status: words(status),
            })),
          ),
        },
        {
          title: `${fullName}: insurance policies`,
          rows: insurancePolicies.map((policy) => ({
            Insurer: insurers.get(policy.insurerId) ?? policy.insurerId,
            'Policy number ends in': policy.policyNumberEnding,
            Policyholder: policy.holderName,
            Start: isoDay(policy.validFrom),
            End: isoDay(policy.validTo),
          })),
        },
        {
          title: `${fullName}: pharmacy orders`,
          rows: pharmacyOrders.flatMap((order) =>
            order.items.map((item) => {
              const substitution = currentSubstitution(item);
              return {
                'Order number': order.id,
                Date: order.createdAt.toISOString(),
                Branch: branches.get(order.branchId) ?? order.branchId,
                Status: words(order.status),
                Medicine: item.name,
                Packs: String(item.quantity),
                'Amount (Rs)': rupees(amountOf(item)),
                'Item status': words(item.status),
                Substitute: substitution?.status === 'ACCEPTED' ? substitution.name : null,
                'Delivery fee for the order (Rs)': rupees(order.deliveryFeePaise),
                'Delivered to': [order.deliveryAddress, order.pincode].filter(Boolean).join(', '),
                'Message from the pharmacy': order.pharmacyMessage,
              };
            }),
          ),
        },
        {
          title: `${fullName}: uploaded prescriptions`,
          rows: prescriptionUploads.map(({ id, createdAt }) => ({
            'Upload number': id,
            Uploaded: createdAt.toISOString(),
          })),
        },
      );
    }
    sections.push({
      title: 'Payments',
      rows: account.paymentAttempts.map((payment) => ({
        Date: (payment.paidAt ?? payment.createdAt).toISOString(),
        For: words(payment.purpose),
        Person: payment.profile?.fullName ?? null,
        Branch: branches.get(payment.branchId) ?? payment.branchId,
        'Amount (Rs)': rupees(payment.amountPaise),
        Status: words(payment.status),
        Method: payment.method,
        'Receipt number': payment.hisReceiptId,
        Refunds: payment.refunds
          .map(({ amountPaise, status }) => `Rs ${rupees(amountPaise)} (${words(status)})`)
          .join(', '),
      })),
    });
    return { createdAt: new Date().toISOString(), sections };
  }

  private async appointmentRows(hisPatientId: string, branches: Map<string, string>) {
    const appointments = await this.scheduling.listAppointments(hisPatientId);
    const doctors = new Map<string, string>();
    for (const doctorId of new Set(appointments.map((appointment) => appointment.doctorId))) {
      doctors.set(doctorId, (await this.scheduling.getDoctor(doctorId))?.name ?? doctorId);
    }
    return appointments
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
      .map(({ appointmentId, doctorId, branchId, mode, startsAt, status }) => ({
        'Booking ID': appointmentId,
        Time: startsAt,
        Doctor: doctors.get(doctorId)!,
        Branch: branches.get(branchId) ?? branchId,
        Type: words(mode),
        Status: words(status),
      }));
  }
}

function isDependant({ dateOfBirth, mobile }: Profile): boolean {
  return !mobile || !isAdult(isoDay(dateOfBirth));
}

function detailsRow(person: Profile & { relationship: string }) {
  const contact = [
    person.emergencyContactName,
    person.emergencyContactRelationship,
    person.emergencyContactMobile,
  ];
  return {
    Name: person.fullName,
    'Relationship to you': words(person.relationship),
    'Hospital ID': person.hisPatientId,
    'Date of birth': isoDay(person.dateOfBirth),
    Gender: words(person.gender),
    'Mobile number': person.mobile,
    Email: person.email,
    Address: person.address,
    'Blood group': person.bloodGroup,
    Allergies: person.allergies.join(', '),
    'Emergency contact': contact.filter(Boolean).join(', '),
  };
}

function consentRow(consent: Consent & { profile: Profile | null }) {
  return {
    Consent: words(consent.type),
    About: consent.profile?.fullName ?? null,
    Version: consent.textVersion,
    Given: consent.grantedAt.toISOString(),
    Withdrawn: consent.withdrawnAt?.toISOString() ?? null,
  };
}

/** TERMS_OF_USE becomes "Terms of use". */
function words(value: string): string {
  const text = value.toLowerCase().replace(/[_-]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const rupees = (paise: number) => (paise / 100).toFixed(2);
