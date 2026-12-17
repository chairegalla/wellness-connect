# Proposal

## Why

Patients of the Wellness Hospital Group have to deal with each hospital branch separately, by phone, at front desks and on paper. They book appointments, collect reports, pay bills, refill prescriptions and file insurance claims in different places. One mobile app for all branches gives patients and their families self-service access to their care. It also takes routine work off front-desk and pharmacy staff.

## What Changes

- New cross-platform mobile app for iOS and Android (Wellness Connect), built from a single React Native codebase.
- New backend API that the app calls. It connects to the hospital group's existing systems through integration adapters: patient registration, scheduling, lab and EMR, billing, pharmacy and insurance desk.
- Patients can register, sign in securely, manage family-member profiles (including members shared between accounts), withdraw consents, export their data and delete their account.
- Patients can search doctors across all branches and book, reschedule or cancel appointments. They are told when the hospital cancels or moves an appointment, and see check-in and no-show status.
- Patients can view and download lab reports, prescriptions and visit history. Sensitive results are held until the doctor releases them.
- Patients can pay hospital bills, in full or in part, and inpatient advance deposits in the app, and get receipts or GST tax invoices.
- Patients can hold video consultations with doctors, after telemedicine consent, with identity confirmed by the doctor.
- Patients can order medicines from the hospital pharmacy, including refills of prescribed medicines, and track the orders. Delivery charges, restricted medicines and out-of-stock substitutes are handled.
- Patients can keep a list of the medicines they currently take and get dose reminders.
- Patients can store insurance policy details, check coverage and the status of cashless and reimbursement claims, and download the documents a reimbursement claim needs.
- Every patient gets a home screen, a one-tap emergency call, a notification inbox and preferences, accessibility support, clear offline and error states, and help and support. The backend can require an app update, announce maintenance and turn features on or off.
- App-wide security and privacy protections: device and app integrity checks, signed updates, active sessions and new-device alerts, re-authentication for sensitive actions, stolen-session detection, OTP abuse limits, access checks on every record, safe uploads, a tamper-proof audit trail, security monitoring and breach response, data retention, and parental consent for children's data.
- This is a new product, so nothing existing breaks.

**Assumptions** (to be confirmed during review):
- The hospital group already runs a hospital information system (HIS) with patient, scheduling, lab, billing and pharmacy data. The backend integrates with it rather than replacing it. Until the real interfaces are available, a mock adapter stands in so the app can be developed.
- "Pharmacy" means ordering medicines from the hospital pharmacy. "Medicines" means the patient's own medication list and dose reminders.
- The first release is for patients only. Staff and doctor tools are out of scope, except the doctor side of video consultations, which uses a web link.

**Out of scope for this change:** staff and admin portals, building a new EMR or HIS, in-app chat with doctors outside a consultation, wearable or device data, diagnostic home-collection booking, and integration with ABDM (ABHA health IDs).

## Capabilities

### New Capabilities
- `app-platform`: the home screen, emergency access, notification inbox and preferences, minimum app version and maintenance mode, feature availability, accessibility, app language, error and offline states, and help and support.
- `patient-accounts`: registration, sign-in, session security, the primary patient profile, consents, data export and account deletion.
- `family-profiles`: adding, managing and switching between family-member profiles, members shared between accounts, revoking access and dependents turning 18.
- `doctor-directory`: browsing and searching doctors by specialty, branch and availability.
- `appointment-booking`: booking, rescheduling, cancelling and receiving reminders for in-person and video appointments.
- `medical-records`: viewing and downloading lab reports, prescriptions and visit history.
- `bill-payments`: viewing outstanding bills, paying online and accessing receipts.
- `telehealth-consultations`: joining and conducting scheduled video consultations.
- `pharmacy-orders`: ordering medicines (including prescription refills) for pickup or delivery and tracking order status.
- `medication-management`: maintaining a personal medication list with dose reminders.
- `insurance-details`: storing insurance policies, viewing coverage and tracking claim status.
- `security-privacy`: app-wide security and privacy protections, including device integrity, session security, access checks, upload safety, audit trail, monitoring, breach response, data retention and children's data.

### Modified Capabilities
- None. This is a new project with no existing specs.

## Impact

- **Code:** new `mobile/` React Native (Expo) app and new `backend/` API service (NestJS, PostgreSQL, Redis) in this repository's monorepo, plus Terraform infrastructure code.
- **Hosting:** a managed cloud in an Indian region (AWS Mumbai by default) with separate dev, staging and production environments, and a VPN link to the hospital data centre for the HIS.
- **External systems:** HIS integration through adapters; a payment gateway; a video-calling provider; a push-notification service (APNs and FCM); SMS or email delivery for one-time passwords (OTPs).
- **Security and compliance:** the app handles protected health information and payment data. That means encryption in transit and at rest, audit logging, and consent capture. Payment card data must stay with the payment gateway to keep the app out of PCI DSS scope. Cyber incidents must be reported to CERT-In within 6 hours, personal data breaches handled as the DPDP Act requires, and an independent penetration test passed before launch.
- **Operations:** the iOS App Store and Google Play listings need a hospital-group developer account, a privacy policy and health-data declarations.
