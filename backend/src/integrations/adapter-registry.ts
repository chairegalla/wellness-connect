import type { Abstract, Type } from '@nestjs/common';
import { ClamAvMalwareScannerAdapter } from './clamav/clamav-malware-scanner.adapter.js';
import { MockAuditArchiveAdapter } from './mock/mock-audit-archive.adapter.js';
import { MockBillingAdapter } from './mock/mock-billing.adapter.js';
import { MockFileStorageAdapter } from './mock/mock-file-storage.adapter.js';
import { MockHisPatientAdapter } from './mock/mock-his-patient.adapter.js';
import { MockInsuranceAdapter } from './mock/mock-insurance.adapter.js';
import { MockMalwareScannerAdapter } from './mock/mock-malware-scanner.adapter.js';
import { MockOtpAdapter } from './mock/mock-otp.adapter.js';
import { MockPaymentGatewayAdapter } from './mock/mock-payment-gateway.adapter.js';
import { MockPharmacyAdapter } from './mock/mock-pharmacy.adapter.js';
import { MockPushAdapter } from './mock/mock-push.adapter.js';
import { MockRecordsAdapter } from './mock/mock-records.adapter.js';
import { MockSchedulingAdapter } from './mock/mock-scheduling.adapter.js';
import { MockSmsAdapter } from './mock/mock-sms.adapter.js';
import { MockVideoAdapter } from './mock/mock-video.adapter.js';
import { AuditArchive } from './ports/audit-archive.port.js';
import { BillingPort } from './ports/billing.port.js';
import { FileStorage } from './ports/file-storage.port.js';
import { HisPatientPort } from './ports/his-patient.port.js';
import { InsurancePort } from './ports/insurance.port.js';
import { MalwareScanner } from './ports/malware-scanner.port.js';
import { OtpSender } from './ports/otp.port.js';
import { PaymentGateway } from './ports/payment-gateway.port.js';
import { PharmacyPort } from './ports/pharmacy.port.js';
import { PushSender } from './ports/push.port.js';
import { RecordsPort } from './ports/records.port.js';
import { SchedulingPort } from './ports/scheduling.port.js';
import { SmsSender } from './ports/sms.port.js';
import { VideoProvider } from './ports/video.port.js';
import { S3AuditArchiveAdapter } from './s3/s3-audit-archive.adapter.js';
import { S3FileStorageAdapter } from './s3/s3-file-storage.adapter.js';

export const DEFAULT_ADAPTER = 'mock';

export interface PortRegistration<P = unknown> {
  /** The injection token, which is the port's abstract class. */
  port: Abstract<P>;
  /** The environment variable that names the adapter to use. */
  envVar: string;
  /** Available adapters by name. Every port has `mock`; production adapters are added here. */
  adapters: Record<string, Type<P>>;
}

function register<P>(
  port: Abstract<P>,
  envVar: string,
  adapters: Record<string, Type<P>> & { mock: Type<P> },
): PortRegistration<P> {
  return { port, envVar, adapters };
}

/** Every external system the backend talks to (design decision 4). */
export const PORT_REGISTRY = {
  hisPatient: register(HisPatientPort, 'HIS_PATIENT_ADAPTER', { mock: MockHisPatientAdapter }),
  scheduling: register(SchedulingPort, 'SCHEDULING_ADAPTER', { mock: MockSchedulingAdapter }),
  records: register(RecordsPort, 'RECORDS_ADAPTER', { mock: MockRecordsAdapter }),
  billing: register(BillingPort, 'BILLING_ADAPTER', { mock: MockBillingAdapter }),
  pharmacy: register(PharmacyPort, 'PHARMACY_ADAPTER', { mock: MockPharmacyAdapter }),
  insurance: register(InsurancePort, 'INSURANCE_ADAPTER', { mock: MockInsuranceAdapter }),
  paymentGateway: register(PaymentGateway, 'PAYMENT_GATEWAY_ADAPTER', {
    mock: MockPaymentGatewayAdapter,
  }),
  video: register(VideoProvider, 'VIDEO_ADAPTER', { mock: MockVideoAdapter }),
  otp: register(OtpSender, 'OTP_ADAPTER', { mock: MockOtpAdapter }),
  sms: register(SmsSender, 'SMS_ADAPTER', { mock: MockSmsAdapter }),
  push: register(PushSender, 'PUSH_ADAPTER', { mock: MockPushAdapter }),
  fileStorage: register(FileStorage, 'FILE_STORAGE_ADAPTER', {
    mock: MockFileStorageAdapter,
    s3: S3FileStorageAdapter,
  }),
  auditArchive: register(AuditArchive, 'AUDIT_ARCHIVE_ADAPTER', {
    mock: MockAuditArchiveAdapter,
    s3: S3AuditArchiveAdapter,
  }),
  malwareScanner: register(MalwareScanner, 'MALWARE_SCANNER_ADAPTER', {
    mock: MockMalwareScannerAdapter,
    clamav: ClamAvMalwareScannerAdapter,
  }),
} satisfies Record<string, PortRegistration>;

export type PortName = keyof typeof PORT_REGISTRY;
