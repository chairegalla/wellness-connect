import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeBillingContract } from '../contracts/billing.contract.js';
import { describeFileStorageContract } from '../contracts/file-storage.contract.js';
import { describeHisPatientContract } from '../contracts/his-patient.contract.js';
import { describeInsuranceContract } from '../contracts/insurance.contract.js';
import {
  describeOtpContract,
  describePushContract,
  describeSmsContract,
} from '../contracts/messaging.contract.js';
import { describeMalwareScannerContract } from '../contracts/malware-scanner.contract.js';
import { MockMalwareScannerAdapter } from './mock-malware-scanner.adapter.js';
import { describePaymentGatewayContract } from '../contracts/payment-gateway.contract.js';
import { describePharmacyContract } from '../contracts/pharmacy.contract.js';
import { describeRecordsContract } from '../contracts/records.contract.js';
import { describeSchedulingContract } from '../contracts/scheduling.contract.js';
import { describeVideoContract } from '../contracts/video.contract.js';
import { expectPortError } from '../contracts/helpers.js';
import {
  BRANCH,
  BRANCHES,
  DOCTORS,
  INSURERS,
  MEDICINES,
  PATIENT,
  PHARMACIES,
  POLICY,
  SLOT_DAYS_AHEAD,
  buildAppointments,
  buildBills,
  buildPatients,
  buildSlots,
} from './fixtures/index.js';
import { MockBillingAdapter } from './mock-billing.adapter.js';
import { MockFileStorageAdapter } from './mock-file-storage.adapter.js';
import { MockHisPatientAdapter } from './mock-his-patient.adapter.js';
import { MockInsuranceAdapter } from './mock-insurance.adapter.js';
import { MockOtpAdapter } from './mock-otp.adapter.js';
import { MockPaymentGatewayAdapter, signMockWebhook } from './mock-payment-gateway.adapter.js';
import { MockPharmacyAdapter } from './mock-pharmacy.adapter.js';
import { MockPushAdapter } from './mock-push.adapter.js';
import { MockRecordsAdapter } from './mock-records.adapter.js';
import { MockSchedulingAdapter } from './mock-scheduling.adapter.js';
import { MockSmsAdapter } from './mock-sms.adapter.js';
import { MockVideoAdapter } from './mock-video.adapter.js';

const lakshmi = buildPatients(new Date()).find((patient) => patient.patientId === PATIENT.lakshmi)!;

describeHisPatientContract('mock', () => ({
  adapter: new MockHisPatientAdapter(),
  existing: lakshmi,
  newPatient: {
    fullName: 'Test Patient',
    dateOfBirth: '1995-05-05',
    sex: 'other',
    mobile: '+919000000999',
    branchId: BRANCH.nizamabad,
  },
}));

describeSchedulingContract('mock', () => {
  const now = Date.now();
  return {
    adapter: new MockSchedulingAdapter(),
    patientId: PATIENT.arun,
    doctorId: 'DR-002',
    from: new Date(now).toISOString(),
    to: new Date(now + SLOT_DAYS_AHEAD * 24 * 60 * 60_000).toISOString(),
  };
});

describeRecordsContract('mock', () => ({
  adapter: new MockRecordsAdapter(),
  patientId: PATIENT.lakshmi,
}));

describeBillingContract('mock', () => {
  const adapter = new MockBillingAdapter();
  return {
    adapter,
    patientId: PATIENT.lakshmi,
    openBillId: 'BILL-8002',
    depositPatientId: PATIENT.kamala,
    issueFinalBill: async (admissionId) => adapter.issueFinalBill(admissionId).billId,
  };
});

describePharmacyContract('mock', () => {
  const adapter = new MockPharmacyAdapter();
  return {
    adapter,
    patientId: PATIENT.lakshmi,
    branchId: BRANCH.ameerpet,
    searchText: 'metformin',
    orderableMedicineId: 'MED-007',
    restrictedMedicineId: 'MED-020',
    outOfStock: { medicineId: 'MED-015', substituteId: 'MED-022' },
    proposeSubstitute: async ({ orderId }, medicineId, substituteId) =>
      adapter.simulateProposal(orderId, medicineId, substituteId),
    rejectItem: async ({ orderId }, medicineId) =>
      adapter.simulateRejection(orderId, [medicineId], 'The photo cannot be read'),
    pack: async ({ orderId }) => adapter.simulateStatus(orderId, 'packed'),
  };
});

const POLICY_DETAILS = {
  reference: 'policy-1',
  patientId: PATIENT.lakshmi,
  holderName: 'Venkat Rao',
  validFrom: '2026-06-01',
  validTo: '2027-05-31',
};
describeInsuranceContract('mock', () => ({
  adapter: new MockInsuranceAdapter(),
  patientId: PATIENT.lakshmi,
  validPolicy: { ...POLICY.raoFamily, ...POLICY_DETAILS },
  rejectedPolicy: { ...POLICY.lapsed, ...POLICY_DETAILS },
  claimId: 'CLM-4002',
  closedClaimId: 'CLM-4003',
}));

describePaymentGatewayContract('mock', () => {
  const adapter = new MockPaymentGatewayAdapter();
  return {
    adapter,
    signWebhook: signMockWebhook,
    paymentWebhook: (order) => adapter.simulatePayment(order.gatewayOrderId).rawBody,
    capturePayment: async (order) =>
      adapter.simulatePayment(order.gatewayOrderId).payment.gatewayPaymentId,
  };
});

describeVideoContract('mock', () => {
  const adapter = new MockVideoAdapter();
  return { adapter, enter: async (roomId, role) => adapter.simulateJoin(roomId, role) };
});

describeOtpContract('mock', () => ({ adapter: new MockOtpAdapter(), mobile: lakshmi.mobile }));

describeSmsContract('mock', () => ({ adapter: new MockSmsAdapter(), mobile: lakshmi.mobile }));

describePushContract('mock', () => ({
  adapter: new MockPushAdapter(),
  validToken: 'ExponentPushToken[valid-device]',
  invalidToken: 'invalid-uninstalled-device',
}));

describeFileStorageContract('mock', () => {
  const adapter = new MockFileStorageAdapter();
  const download = async (link: string) => adapter.open(link.split('/').at(-1)!)?.data ?? null;
  return { adapter, download };
});

describe('seeded fixtures', () => {
  const now = new Date();

  it('has 7 branches and 30 doctors, each doctor at a real branch with a fee there', () => {
    const branchIds = BRANCHES.map((branch) => branch.branchId);

    expect(BRANCHES).toHaveLength(7);
    expect(DOCTORS).toHaveLength(30);
    expect(new Set(DOCTORS.map((doctor) => doctor.doctorId)).size).toBe(30);
    for (const doctor of DOCTORS) {
      for (const branchId of doctor.branchIds) {
        expect(branchIds).toContain(branchId);
        expect(
          doctor.fees.some((fee) => fee.branchId === branchId && fee.mode === 'in-person'),
        ).toBe(true);
      }
    }
  });

  it('has at least 5 doctors at every branch, and appointments only where the doctor works', () => {
    const worksAt = (doctorId: string, branchId: string) =>
      DOCTORS.some((doctor) => doctor.doctorId === doctorId && doctor.branchIds.includes(branchId));

    for (const { branchId } of BRANCHES) {
      const doctors = DOCTORS.filter((doctor) => doctor.branchIds.includes(branchId));
      expect(doctors.length).toBeGreaterThanOrEqual(5);
    }
    for (const { doctorId, branchId } of buildAppointments(now)) {
      expect(worksAt(doctorId, branchId), `${doctorId} at ${branchId}`).toBe(true);
    }
  });

  it('builds unique slots for the next 14 days, none on a Sunday or in the past', () => {
    const slots = buildSlots(now);

    expect(slots.length).toBeGreaterThan(1000);
    expect(new Set(slots.map((slot) => slot.slotId)).size).toBe(slots.length);
    for (const slot of slots) {
      expect(Date.parse(slot.startsAt)).toBeGreaterThan(now.getTime());
      const istDay = new Date(Date.parse(slot.startsAt) + 330 * 60_000).getUTCDay();
      expect(istDay).not.toBe(0);
    }
  });

  it('places every upcoming booked appointment on a generated slot', () => {
    const slotKeys = new Set(buildSlots(now).map((slot) => `${slot.doctorId}@${slot.startsAt}`));
    const upcoming = buildAppointments(now).filter(
      (appointment) => appointment.status === 'booked',
    );

    expect(upcoming.length).toBeGreaterThan(0);
    for (const appointment of upcoming) {
      expect(slotKeys).toContain(`${appointment.doctorId}@${appointment.startsAt}`);
    }
  });

  it('refers only to doctors and patients that exist', () => {
    const doctorIds = new Set(DOCTORS.map((doctor) => doctor.doctorId));
    const patientIds = new Set(buildPatients(now).map((patient) => patient.patientId));

    for (const appointment of buildAppointments(now)) {
      expect(doctorIds).toContain(appointment.doctorId);
      expect(patientIds).toContain(appointment.patientId);
    }
    for (const bill of buildBills(now)) expect(patientIds).toContain(bill.patientId);
  });

  it('has a pharmacy catalog with restricted medicines and insurers', () => {
    expect(MEDICINES.length).toBeGreaterThanOrEqual(20);
    expect(MEDICINES.some((medicine) => medicine.restricted)).toBe(true);
    expect(MEDICINES.some((medicine) => !medicine.prescriptionRequired)).toBe(true);
    expect(MEDICINES.some((medicine) => medicine.pickupOnly === 'schedule-x')).toBe(true);
    expect(PHARMACIES.map(({ branchId }) => branchId).sort()).toEqual(
      BRANCHES.map(({ branchId }) => branchId).sort(),
    );
    expect(INSURERS.length).toBeGreaterThanOrEqual(5);
    expect(INSURERS.some(({ cashlessBranchIds }) => cashlessBranchIds.length === 0)).toBe(true);
  });

  it('has a daughter who turns 18 in 20 days, and a duplicate HIS record', async () => {
    const adapter = new MockHisPatientAdapter();
    const diya = await adapter.getPatient(PATIENT.diya);
    const duplicates = await adapter.findByMobileAndDateOfBirth('+919000000021', '1978-07-30');

    const eighteenth = new Date(diya!.dateOfBirth);
    eighteenth.setUTCFullYear(eighteenth.getUTCFullYear() + 18);
    const daysAway = (eighteenth.getTime() - now.getTime()) / (24 * 60 * 60_000);
    expect(daysAway).toBeGreaterThan(18);
    expect(daysAway).toBeLessThan(21);
    expect(duplicates).toHaveLength(2);
  });
});

describe('mock behaviour beyond the contracts', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets a held slot expire after 10 minutes', async () => {
    vi.useFakeTimers({ now: new Date(), toFake: ['Date'] });
    const adapter = new MockSchedulingAdapter();
    const [slot] = await adapter.listSlots({
      doctorId: 'DR-003',
      from: new Date().toISOString(),
      to: new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString(),
    });
    const hold = await adapter.holdSlot(slot!.slotId, PATIENT.arun);

    vi.setSystemTime(Date.now() + 10 * 60_000 + 1);

    await expectPortError(adapter.confirmHold(hold.holdId), 'CONFLICT');
    await expect(adapter.holdSlot(slot!.slotId, PATIENT.lakshmi)).resolves.toMatchObject({
      slotId: slot!.slotId,
    });
  });

  it('hides a sensitive report the doctor has not released', async () => {
    const report = await new MockRecordsAdapter().getReport('RPT-1005');

    expect(report).toMatchObject({ category: 'histopathology', releasedToPatient: false });
  });

  it('keeps OTP codes in memory instead of sending SMS', async () => {
    const adapter = new MockOtpAdapter();
    const message = {
      mobile: lakshmi.mobile,
      code: '123456',
      purpose: 'registration' as const,
      text: '123456 is your code.',
    };
    await adapter.send(message);

    expect(adapter.sent).toEqual([message]);
  });

  it('simulates a signed capture webhook that the gateway accepts', async () => {
    const adapter = new MockPaymentGatewayAdapter();
    const order = await adapter.createOrder({
      amountPaise: 175_000,
      currency: 'INR',
      receipt: 'attempt-1',
      idempotencyKey: 'attempt-1',
    });

    const { payment, rawBody, signature } = adapter.simulatePayment(order.gatewayOrderId);

    expect(payment).toMatchObject({ amountPaise: 175_000, status: 'captured' });
    expect(adapter.verifyWebhookSignature(rawBody, signature)).toBe(true);
  });

  it('refuses to refund a failed payment', async () => {
    const adapter = new MockPaymentGatewayAdapter();
    const order = await adapter.createOrder({
      amountPaise: 50_000,
      currency: 'INR',
      receipt: 'attempt-2',
      idempotencyKey: 'attempt-2',
    });
    const { payment } = adapter.simulatePayment(order.gatewayOrderId, { status: 'failed' });

    await expectPortError(
      adapter.createRefund({
        gatewayPaymentId: payment.gatewayPaymentId,
        amountPaise: 100,
        idempotencyKey: 'refund-2',
      }),
      'REJECTED',
    );
  });

  it('gives each adapter instance its own copy of the data', async () => {
    const first = new MockBillingAdapter();
    const second = new MockBillingAdapter();

    await first.postPayment({
      target: { type: 'bill', billId: 'BILL-8002' },
      amountPaise: 100,
      gatewayPaymentId: 'pay_isolation',
      paidAt: new Date().toISOString(),
    });

    expect((await first.getBill('BILL-8002'))!.paidPaise).toBe(100);
    expect((await second.getBill('BILL-8002'))!.paidPaise).toBe(0);
  });
});

describeMalwareScannerContract('mock', () => ({ adapter: new MockMalwareScannerAdapter() }));
