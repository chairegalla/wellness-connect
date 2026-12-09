# Proposal

## Why

Patients of the Wellness Hospital Group have to deal with each hospital branch separately, by phone, at front desks and on paper. They book appointments, collect reports, pay bills, refill prescriptions and file insurance claims in different places. One mobile app for all branches gives patients and their families self-service access to their care. It also takes routine work off front-desk and pharmacy staff.

## What Changes

- New cross-platform mobile app for iOS and Android (Wellness Connect), built from a single React Native codebase.
- New backend API that the app calls. It connects to the hospital group's existing systems through integration adapters: patient registration, scheduling, lab and EMR, billing, pharmacy and insurance desk.
- Patients can register, sign in securely and manage family-member profiles.
- Patients can search doctors across all branches and book, reschedule or cancel appointments.
- Patients can view and download lab reports, prescriptions and visit history.
- Patients can pay hospital bills in the app and get receipts.
- Patients can hold video consultations with doctors.
- Patients can order medicines from the hospital pharmacy, including refills of prescribed medicines, and track the orders.
- Patients can keep a list of the medicines they currently take and get dose reminders.
- Patients can store insurance policy details and check coverage and claim status.
- This is a new product, so nothing existing breaks.

**Assumptions** (to be confirmed during review):
- The hospital group already runs a hospital information system (HIS) with patient, scheduling, lab, billing and pharmacy data. The backend integrates with it rather than replacing it. Until the real interfaces are available, a mock adapter stands in so the app can be developed.
- "Pharmacy" means ordering medicines from the hospital pharmacy. "Medicines" means the patient's own medication list and dose reminders.
- The first release is for patients only. Staff and doctor tools are out of scope, except the doctor side of video consultations, which uses a web link.

**Out of scope for this change:** staff and admin portals, building a new EMR or HIS, in-app chat with doctors outside a consultation, wearable or device data, and diagnostic home-collection booking.

## Capabilities

### New Capabilities
- `patient-accounts`: registration, sign-in, session security and the primary patient profile.
- `family-profiles`: adding, managing and switching between dependent family-member profiles.
- `doctor-directory`: browsing and searching doctors by specialty, branch and availability.
- `appointment-booking`: booking, rescheduling, cancelling and receiving reminders for in-person and video appointments.
- `medical-records`: viewing and downloading lab reports, prescriptions and visit history.
- `bill-payments`: viewing outstanding bills, paying online and accessing receipts.
- `telehealth-consultations`: joining and conducting scheduled video consultations.
- `pharmacy-orders`: ordering medicines (including prescription refills) for pickup or delivery and tracking order status.
- `medication-management`: maintaining a personal medication list with dose reminders.
- `insurance-details`: storing insurance policies, viewing coverage and tracking claim status.

### Modified Capabilities
- None. This is a new project with no existing specs.

## Impact

- **Code:** new `mobile/` React Native (Expo) app and new `backend/` API service in this repository, which currently holds only a README.
- **External systems:** HIS integration through adapters; a payment gateway; a video-calling provider; a push-notification service (APNs and FCM); SMS or email delivery for one-time passwords (OTPs).
- **Security and compliance:** the app handles protected health information and payment data. That means encryption in transit and at rest, audit logging, and consent capture. Payment card data must stay with the payment gateway to keep the app out of PCI DSS scope.
- **Operations:** the iOS App Store and Google Play listings need a hospital-group developer account, a privacy policy and health-data declarations.
