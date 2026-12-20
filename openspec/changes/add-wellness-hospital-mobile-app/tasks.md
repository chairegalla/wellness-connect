# Tasks

## 1. Monorepo and tooling setup

- [x] 1.1 Create an npm workspaces monorepo with `mobile/`, `backend/` and `packages/contracts/`, sharing TypeScript, ESLint and Prettier configs; verify that `npm run lint` and `npm run typecheck` pass at the root
- [ ] 1.2 Scaffold the Expo (TypeScript, Expo Router) app in `mobile/` with the tab layout Home, Appointments, Records, Pharmacy and Profile; verify that it starts with `npx expo start` on an Android emulator and an iOS simulator
- [x] 1.3 Scaffold the NestJS app in `backend/` with a health endpoint, plus a `docker-compose.yml` for PostgreSQL and Redis; verify that `docker compose up` and `GET /health` return 200
- [x] 1.4 Add TanStack Query, Zustand, React Hook Form, Zod and i18n (English strings file) to `mobile/`; verify that the app builds and that a sample query hook test passes
- [x] 1.5 Set up CI (GitHub Actions) to run lint, typecheck and tests for all workspaces; verify that the pipeline runs green on a pull request

## 2. Backend foundations

- [x] 2.1 Define the port interfaces (HIS patient, scheduling, records, billing, pharmacy, insurance, payment gateway, video, OTP, push) and the config-based adapter selection; verify with a unit test that the mock adapters are chosen by default
- [x] 2.2 Build the mock adapters with seeded fixtures: 7 branches, 30 doctors, slots, reports, bills, pharmacy catalog and insurers; verify that the contract tests for each port pass against the mocks
- [x] 2.3 Using Prisma and Prisma Migrate, add the database schema and migrations for accounts, profiles, family links, consents, sessions, device tokens, medications, dose logs, the payment ledger, notifications, notification preferences, data requests and the audit log; verify that the migrations run up and down cleanly
- [x] 2.4 Add the BullMQ job infrastructure and the append-only audit-log service, with PHI redaction in structured logs; verify with tests that audit entries are written and that redacted fields never appear in log output
- [ ] 2.5 Run a spike on the real HIS interfaces (FHIR, REST or DB views) and record the findings in `docs/his-integration.md`, and request the VPN link to the hospital data centre from the hospital IT team; verify that the document lists the endpoint mapping for each port and the VPN request is logged
- [x] 2.6 Add OpenTelemetry tracing and metrics to the backend, with a span per port call, and Sentry to the mobile app with a `beforeSend` filter that removes PHI; verify with a test that a sample crash report contains no PHI fields

## 3. Patient accounts (spec: patient-accounts)

- [x] 3.1 Backend: OTP request and verify, with hashing, 5-minute expiry and a 5-attempt lockout of 15 minutes; verify with tests covering success, wrong OTP and lockout
- [x] 3.2 Backend: registration with consent recording and HIS record linking by mobile number and date of birth, plus JWT and rotating refresh tokens, sign-out revocation and the 30-day expiry; verify with integration tests for new, linked and expired-session cases
- [x] 3.3 Backend: profile read and update (allergies, blood group, emergency contact), mobile number change with OTP re-verification, and an account deletion request; verify with integration tests
- [x] 3.4 Mobile: sign-in, registration, OTP and consent screens, with tokens in SecureStore; verify with React Native Testing Library tests and a Maestro registration flow
- [x] 3.5 Mobile: app lock with biometrics and PIN fallback after 5 minutes in the background, and clearing the cache on sign-out; verify with unit tests on the lock timer and a manual device check
- [x] 3.6 Mobile: profile screen with edit and delete-account actions; verify with screen tests, and document the auth flow in `docs/auth.md`
- [x] 3.7 Backend: account deletion side effects (cancel upcoming bookings and open orders with refunds, remove family links) and the 30-day erasure job that keeps audit and payment records with a pseudonymized account reference; verify with integration tests covering bookings, orders, shared family members and the erasure job
- [x] 3.8 Backend and mobile: consents screen with withdrawal (withdrawing a required consent leads to deletion), and the data export request, 72-hour export job, OTP check before download and 7-day signed link; verify with integration tests and a screen test of the consents list

## 4. Family profiles (spec: family-profiles)

- [x] 4.1 Backend: add, list and remove family members with the limit of 6, adult OTP consent linking, and an `X-Profile-Id` ownership guard on all profile-scoped routes; withdrawing a family consent on the consents screen ends that link; verify with tests, including a cross-account access attempt that returns 403
- [x] 4.2 Mobile: family management screens, a profile switcher in the header and the active-profile banner, with every query keyed by active profile; verify with tests that switching profiles refetches data and shows the banner
- [x] 4.3 Backend: family members shared between accounts (linking works since 4.1; notify the existing holder), member-side "who can see my data" and revoke, and the turning-18 job (notify, 90-day OTP consent window, remove the link and invite by SMS, or keep it when the member has no mobile; children have no number saved in the app, so the notice asks the holder for the member's own number); verify with tests for each case, including that one holder's removal leaves the other link intact
- [x] 4.4 Mobile: shared-member indicator, the "Who can see my data" screen with revoke, and the turning-18 consent prompt (asks for the member's number if the app does not know it, then for their code); verify with screen tests

## 5. Doctor directory (spec: doctor-directory)

- [x] 5.1 Backend: doctor search (name, specialty, symptom keyword), filters, doctor profile with 14-day slots, and the branch list; verify with integration tests for each filter and for the no-results suggestions
- [x] 5.2 Mobile: search screen with a filter sheet, doctor profile, and branch list with a link to the maps app; verify with screen tests and a Maestro search flow
- [x] 5.3 Mobile: emergency call button above the search results for symptoms that can be an emergency, working offline; verify with tests of the symptom list and a screen test without a connection

## 6. Appointment booking (spec: appointment-booking)

- [x] 6.1 Backend: booking through `SchedulingPort` with slot-taken handling, saving the appointment ID on its payment (`PaymentAttempt.appointmentId`) so that a cancellation can refund it, a 10-minute hold for video slots with a release job, and listing upcoming and past appointments with status; verify with tests covering a booking race and hold expiry
- [x] 6.2 Backend: reschedule and cancel with the 2-hour cutoff, starting a refund for prepaid bookings, and reminder jobs at 24 hours and 2 hours; verify with tests on cutoff boundaries and reminder scheduling
- [x] 6.3 Mobile: slot picker (opened by "Book appointment" on the doctor profile, which only shows a "not ready yet" notice until then), booking confirmation, appointments list, and reschedule and cancel flows, with an `/appointment?id=` screen for one appointment, which reminders link to; verify with screen tests and a Maestro booking flow
- [ ] 6.4 Mobile: push notification registration and device-token upload, with taps on a reminder opening the appointment; verify with a test push on the Android emulator (a development build, as Expo Go cannot receive pushes); physical phones are checked in 16.5
- [x] 6.5 Backend: booking limits (5 upcoming per profile, 1 per doctor per day, configurable; slots held for payment count too), the "Pay now" or "Pay at branch" choice for in-person bookings, check-in status and queue token sync from the HIS, and patient no-show marking (in-person from the HIS, video when the join window closes) with no refund; verify with tests on each limit, payment choice and no-show path
- [x] 6.6 Backend: hospital-initiated cancel and move from the HIS, reminders (`ReminderService.plan`) for appointments booked outside the app, with push and SMS, full refunds, alternative slot suggestions, and accept-or-cancel for a moved appointment regardless of the 2-hour cutoff; verify with integration tests
- [x] 6.7 Mobile: limit messages (`BOOKING_LIMIT_REACHED` and `DOCTOR_DAY_LIMIT_REACHED`, also when moving an appointment), check-in and queue token display, no-show "Book again" action and the accept-or-cancel screen for a moved appointment; verify with screen tests

## 7. Bill payments (spec: bill-payments)

- [x] 7.1 Backend: bills list and detail with the insurance-covered amount, gateway order creation with an idempotency key per payment attempt and one attempt in progress per bill, signed webhook handling (a payment that arrives after its booking or order was cancelled is refunded), a reconciliation job, receipt PDF generation and refund status tracking; verify with tests for success, failure, a duplicate attempt and an unclear payment result
- [ ] 7.2 Mobile: bills screens, gateway checkout, the "Payment processing" state, receipt download and refund status; verify with screen tests and a sandbox payment on a device (built and checked with the test checkout on the Android emulator; the sandbox payment waits for the gateway account of the hospital)
- [x] 7.3 Connect video-appointment prepayment (from 6.1) to the checkout: the payment's `targetId` is the `holdId`, the confirmed payment calls `HoldService.confirmPaid`, "Confirm booking" in `book.tsx` works for video slots too (it is off until then), the patient can choose "Pay now" or "Pay at branch" for a visit in person (`payment` in the booking request), and is told when a payment came too late and is refunded; verify end to end that an unpaid hold is released and a paid hold is confirmed
- [x] 7.4 Backend: partial payments within the configured minimum and the amount due, inpatient advance deposit requests with notification and deduction on the final bill, and GST tax invoices for taxable items; verify with tests for several partial payments on one bill, a deposit deducted on the final bill and the invoice tax breakup
- [ ] 7.5 Mobile: amount entry for partial payment, the deposit request screen and invoice download; verify with screen tests and a sandbox partial payment (built and checked with the test checkout on the Android emulator; the sandbox payment waits for the gateway account of the hospital)

## 8. Medical records (spec: medical-records)

- [x] 8.1 Backend: lab reports with status and out-of-range flags, prescriptions, visit history and discharge summaries, PDF download endpoints, audit logging on every view and download, and a report-final notification job with no result values in the payload; verify with integration tests and an assertion on the push payload
- [x] 8.2 Mobile: records screens, a PDF viewer, the share sheet and the "Order from pharmacy" and "Add to my medicines" actions; record screens use FLAG_SECURE on Android and are blurred in the iOS app switcher. Verify with screen tests and a manual screenshot check
- [x] 8.3 Backend and mobile: sensitive report categories (configurable) held as "Awaiting doctor review" with no result values until the release flag is set, with the notification sent on release, or the fallback from design decision 13 if task 2.5 finds no release flag; verify with integration tests that no result values are returned before release

## 9. Telehealth consultations (spec: telehealth-consultations)

- [x] 9.1 Backend: video room creation through `VideoProvider` with recording off, participant tokens valid only in the join window (10 minutes before to 30 minutes after), a doctor no-show job at 15 minutes that offers a reschedule or refund, calling `NoShowService.drop` when the patient joins and when the doctor did not (otherwise the patient is marked as no-show and the fee is kept), and saving the consultation outcome (e-prescription and notes); verify with tests for the join window, unauthorized tokens and no-show handling
- [ ] 9.2 Mobile: Expo development build with the video SDK config plugin, device check screen, waiting room, in-call UI and 60-second auto-reconnect; verify with a manual call between a device and the doctor web link, including a network drop test
- [x] 9.3 Backend and mobile: the not-for-emergencies notice at booking and before joining, telemedicine consent recorded per consultation (by the account holder for a family member, with the relationship), a decline path offering cancellation or an in-person visit, and the patient details and identity confirmation for the doctor, which must be done before an e-prescription is accepted; verify with tests that joining is blocked without consent and that an e-prescription is rejected without identity confirmation
- [x] 9.4 Web page for the doctor behind `DOCTOR_VISIT_URL`, served by the backend: patient details, opening the call, identity confirmation, and the notes with the e-prescription, which are shown once more before they are saved; verify with tests that press its buttons against the real API, and by hand in a browser

## 10. Pharmacy orders (spec: pharmacy-orders)

- [x] 10.1 Backend: catalog search, cart and order creation, a prescription-required check, prescription image upload, pharmacist verify and reject callbacks with a refund for rejected items, delivery-area check, status updates with notifications, and cancellation before packing; verify with integration tests for each status transition and rejection
- [x] 10.2 Mobile: catalog search, cart (including pre-filling it from a prescription), prescription upload, choosing pickup or delivery, checkout and order tracking; verify with screen tests and a Maestro refill flow
- [x] 10.3 Backend: delivery fee, free-delivery threshold and minimum order value per branch, pickup-only restricted medicines with the option to split an order, and pharmacist substitution proposals with patient approval, a 24-hour timeout and price-difference charge or refund; verify with integration tests for each rule
- [x] 10.4 Mobile: delivery charges in the cart, the restricted-item message and split option, and the substitute approval screen; verify with screen tests

## 11. Medication management (spec: medication-management)

- [x] 11.1 Backend: medication list CRUD for each profile, the dose-log sync endpoint and an allergy-match check; verify with unit tests, including a case-insensitive ingredient match
- [x] 11.2 Mobile: medication list screens, adding from a prescription, and local scheduled dose reminders with "Taken" and "Skip" actions that are rescheduled whenever the list changes and stop after the end date; verify with unit tests on the scheduling logic and an offline reminder check on a device
- [x] 11.3 Mobile: 30-day adherence view and the low-supply refill alert (3 days or fewer) that links to a pharmacy order; verify with unit tests on the supply calculation

## 12. Insurance details (spec: insurance-details)

- [x] 12.1 Backend: add policies with encrypted policy numbers and card image upload, verification status from `InsurancePort`, expiry handling, the coverage summary, claims and pre-authorization listing, query notifications and document upload; verify with integration tests, including the insurer-not-empanelled case
- [x] 12.2 Mobile: policy add and list screens, the coverage view, the claims timeline and document upload, and the insurance split shown on bills; verify with screen tests
- [x] 12.3 Backend and mobile: the cashless or reimbursement label on claims, and the single-PDF reimbursement claim pack (final bill, receipts, discharge summary, reports, prescriptions) with an audit entry on download; verify with an integration test of the pack contents and a screen test

## 13. App platform (spec: app-platform)

- [x] 13.1 Backend: the `GET /v1/app-config` endpoint (minimum and recommended versions, maintenance window, feature flags per capability, pilot branch list, emergency number) and branch filtering for the pilot in search and booking; verify with tests that turning off telehealth hides it without a new build and that a non-pilot branch's doctors are not returned
- [x] 13.2 Mobile: app-config check at launch and on foreground with a cached copy, the forced-update and maintenance screens, the dismissible update suggestion, and the emergency call action on the sign-in and home screens using the bundled number; verify with screen tests and a manual offline check that the emergency action opens the dialer
- [x] 13.3 Backend: the notifications table written before every push, the 90-day cleanup job, per-category preferences checked before sending (security messages always sent, promotions off by default); verify with tests that a turned-off category still writes to the inbox and sends no push
- [x] 13.4 Mobile: the notification inbox with unread count and deep links that switch to the right profile, and the notification preferences screen; verify with screen tests
- [x] 13.5 Mobile: the home screen summaries and quick actions for the active profile, with no empty cards; verify with screen tests for a full and an empty profile
- [x] 13.6 Mobile: the offline banner, "temporarily unavailable" states with retry for each feature, and an error boundary so no screen is ever blank; verify with tests that simulate no network and a failing HIS adapter
- [x] 13.7 Mobile and backend: the help section with FAQs, branch phone numbers, the grievance officer's contact, and a problem report that records the app version and device model with no health data; verify with screen tests and a test that the report payload has no PHI
- [x] 13.8 Mobile: language selection that follows the device language when supported; verify with a test that switching language updates screens and that missing translations fall back to English
- [ ] 13.9 Mobile: an accessibility pass (screen-reader labels, 200% font scale, 4.5:1 contrast, 44-point touch targets) on every screen; verify with automated accessibility lint and a manual VoiceOver and TalkBack run of the booking and payment flows (done: lint rules, contrast test and the main screens at 200% on the emulator; still open: listening to the booking and payment flows with VoiceOver on an iPhone and TalkBack on an Android phone)

## 14. Cloud infrastructure and environments

- [ ] 14.1 Write Terraform modules for the network, ECS Fargate (API and worker services), RDS PostgreSQL, ElastiCache Redis, S3 with KMS, Secrets Manager, the load balancer with WAF, ECR and CloudWatch alarms, in the Mumbai region; verify that `terraform plan` is clean for the dev environment (done: everything in `infra/`, with plans for all three environments against a pretended AWS in CI; still open: a plan with a real account)
- [ ] 14.2 Create the dev, staging and production environments in separate AWS accounts (production Multi-AZ, with backups copied to Hyderabad); verify that `GET /health` returns 200 in each environment, and add the S3 adapter for `FileStorage` with its contract test (the adapter is done)
- [ ] 14.3 Extend CI with container builds pushed to ECR, a migration step, automatic deployment to dev and approval-gated deployment to staging and production; verify with a deployment to dev from a merged pull request (the image and its check in CI are done; still open: ECR and the deployments)
- [ ] 14.4 Set up EAS build profiles and EAS Update channels for development, staging and production, each with its own API domain; verify that a staging build calls only the staging API (done: the profiles, and a check that stops a build without an HTTPS address; still open: the Expo account, the API domains, `expo-updates` and the first builds, see `docs/app-builds.md`)
- [ ] 14.5 Connect staging and production to the hospital data centre over the site-to-site VPN; verify that the HIS test endpoint is reachable from staging and from nowhere outside the VPN
- [ ] 14.6 Run a backup restore drill in the disaster-recovery region; verify that the recovery point and recovery time targets in design decision 19 are met, and record the results in `docs/disaster-recovery.md`

## 15. Security and privacy (spec: security-privacy)

- [x] 15.1 Add CodeQL, `npm audit`, Dependabot, gitleaks and the ad and tracking SDK deny-list check to CI; verify that a pull request with a planted test secret and a denied package fails
- [x] 15.2 Backend: the record-access guard and repository filtering by linked profile IDs, returning "not found" and logging a security event; verify with an automated test that requests another profile's ID on every profile-scoped endpoint
- [x] 15.3 Backend: refresh token families with reuse detection, the sessions table, the active-sessions list and remote sign-out, and new-device alerts by SMS and push; verify with tests for token reuse, remote sign-out and the new-device alert
- [x] 15.4 Backend and mobile: step-up re-authentication with biometrics or PIN for the listed sensitive actions, valid for 5 minutes; verify with tests that each listed endpoint rejects a request without a fresh step-up token
- [ ] 15.5 Backend and mobile: OTP rate limits per number, device and IP address, bulk-request blocking, the "never share" OTP text and SMS auto-read; verify with tests for the sixth request in an hour and for bulk requests from one device (done: the limits, the block with its alert, the text of the SMS, and the code offered by the phone's keyboard; still open: filling it in without a tap on Android, which needs the SMS Retriever in a build of our own)
- [ ] 15.6 Mobile and backend: Play Integrity and App Attest checks, the rooted or jailbroken device restrictions, EAS Update code signing and verified App Links and Universal Links; verify on test devices that a modified build is rejected, a rooted device is restricted and an unsigned update is refused
- [x] 15.7 Backend: the upload quarantine bucket, ClamAV scanning worker, metadata stripping, and file type and size limits; verify with tests using the EICAR test file and a photo with GPS data
- [ ] 15.8 Backend: audit log streaming to the Object Lock bucket with 3-year retention and a separate read role, and the nightly retention job, which also erases profiles that no account has been linked to for 30 days; verify that an audit object cannot be deleted and that expired OTP and inbox rows are removed (the code is done, and a test shows that a locked audit file cannot be deleted; still open: the bucket itself and the role to read it, which come with 14.1)
- [x] 15.9 Mobile and backend: parental consent with OTP when adding a family member under 18 (backend done in 4.1, the guardian confirmation and codes in the app in 4.2), and the first-time share warning; verify with screen tests and an integration test that a child profile cannot be created without consent
- [ ] 15.10 Infrastructure: KMS keys, yearly JWT key rotation with key IDs, CloudTrail, GuardDuty, Security Hub, security event alarms, IAM Identity Center with multi-factor sign-in and time-limited production access; verify with a key rotation drill and a test alarm (done: key IDs and the change of the JWT key, with a test of every step, and the alert for bulk record access; still open: everything in AWS)
- [ ] 15.11 Write the incident response runbook in `docs/incident-response.md`, covering the 6-hour CERT-In report, DPDP breach notifications and patient messages; verify with a tabletop exercise and record the results (the runbook is written; still open: the names, a legal check and the exercise, which the hospital has to do)

## 16. Hardening and release readiness

- [ ] 16.1 Add certificate pinning, check that no PHI is in persisted storage or push payloads, and complete the OWASP MASVS level 2 checklist; verify with a security checklist in `docs/security.md` with every item checked (done: the check of storage and push payloads, and the checklist; still open: certificate pinning, which needs the API domains of 14.4, and the items marked open in the checklist)
- [ ] 16.2 Run the full Maestro suite end to end against the dev backend with mock adapters across all capabilities; verify that the suite passes on Android and iOS
- [ ] 16.3 Have an independent CERT-In empanelled auditor run a penetration test of the app, API and cloud setup in staging; verify that all critical and high findings are fixed and retested before launch
- [ ] 16.4 Prepare EAS Build and Submit configs, the privacy policy, health-data declarations for the App Store and Play Store, and a legal and compliance review that covers the DPDP Act and the Telemedicine Practice Guidelines; verify that internal distribution builds install on test devices
- [ ] 16.5 Check push notifications on physical Android phones, including brands that limit background apps (Xiaomi, Oppo, Vivo, Samsung), and on an iPhone. Use a build of our own, because Expo Go can neither create the medicine reminder channel nor be opened by a notification; verify that reminders arrive with the app closed and open the right appointment, and that "Taken" and "Skip" on a medicine reminder are logged, also without a network

## Workflow follow-up

- Swap mock adapters for production HIS adapters at the pilot branch once the interfaces from task 2.5 are available.
- Archive this change after review and the pilot sign-off.
