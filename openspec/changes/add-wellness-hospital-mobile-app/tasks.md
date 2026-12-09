# Tasks

## 1. Monorepo and tooling setup

- [ ] 1.1 Create an npm workspaces monorepo with `mobile/`, `backend/` and `packages/contracts/`, sharing TypeScript, ESLint and Prettier configs; verify that `npm run lint` and `npm run typecheck` pass at the root
- [ ] 1.2 Scaffold the Expo (TypeScript, Expo Router) app in `mobile/` with the tab layout Home, Appointments, Records, Pharmacy and Profile; verify that it starts with `npx expo start` on an Android emulator and an iOS simulator
- [ ] 1.3 Scaffold the NestJS app in `backend/` with a health endpoint, plus a `docker-compose.yml` for PostgreSQL and Redis; verify that `docker compose up` and `GET /health` return 200
- [ ] 1.4 Add TanStack Query, Zustand, React Hook Form, Zod and i18n (English strings file) to `mobile/`; verify that the app builds and that a sample query hook test passes
- [ ] 1.5 Set up CI (GitHub Actions) to run lint, typecheck and tests for all workspaces; verify that the pipeline runs green on a pull request

## 2. Backend foundations

- [ ] 2.1 Define the port interfaces (HIS patient, scheduling, records, billing, pharmacy, insurance, payment gateway, video, OTP, push) and the config-based adapter selection; verify with a unit test that the mock adapters are chosen by default
- [ ] 2.2 Build the mock adapters with seeded fixtures: 3 branches, 30 doctors, slots, reports, bills, pharmacy catalog and insurers; verify that the contract tests for each port pass against the mocks
- [ ] 2.3 Add the database schema and migrations for accounts, profiles, family links, consents, sessions, device tokens, medications, dose logs, the payment ledger and the audit log; verify that the migrations run up and down cleanly
- [ ] 2.4 Add the BullMQ job infrastructure and the append-only audit-log service, with PHI redaction in structured logs; verify with tests that audit entries are written and that redacted fields never appear in log output
- [ ] 2.5 Run a spike on the real HIS interfaces (FHIR, REST or DB views) and record the findings in `docs/his-integration.md`; verify that the document lists the endpoint mapping for each port

## 3. Patient accounts (spec: patient-accounts)

- [ ] 3.1 Backend: OTP request and verify, with hashing, 5-minute expiry and a 5-attempt lockout of 15 minutes; verify with tests covering success, wrong OTP and lockout
- [ ] 3.2 Backend: registration with consent recording and HIS record linking by mobile number and date of birth, plus JWT and rotating refresh tokens, sign-out revocation and the 30-day expiry; verify with integration tests for new, linked and expired-session cases
- [ ] 3.3 Backend: profile read and update (allergies, blood group, emergency contact), mobile number change with OTP re-verification, and an account deletion request; verify with integration tests
- [ ] 3.4 Mobile: sign-in, registration, OTP and consent screens, with tokens in SecureStore; verify with React Native Testing Library tests and a Maestro registration flow
- [ ] 3.5 Mobile: app lock with biometrics and PIN fallback after 5 minutes in the background, and clearing the cache on sign-out; verify with unit tests on the lock timer and a manual device check
- [ ] 3.6 Mobile: profile screen with edit and delete-account actions; verify with screen tests, and document the auth flow in `docs/auth.md`

## 4. Family profiles (spec: family-profiles)

- [ ] 4.1 Backend: add, list and remove family members with the limit of 6, adult OTP consent linking, and an `X-Profile-Id` ownership guard on all profile-scoped routes; verify with tests, including a cross-account access attempt that returns 403
- [ ] 4.2 Mobile: family management screens, a profile switcher in the header and the active-profile banner, with every query keyed by active profile; verify with tests that switching profiles refetches data and shows the banner

## 5. Doctor directory (spec: doctor-directory)

- [ ] 5.1 Backend: doctor search (name, specialty, symptom keyword), filters, doctor profile with 14-day slots, and the branch list; verify with integration tests for each filter and for the no-results suggestions
- [ ] 5.2 Mobile: search screen with a filter sheet, doctor profile, and branch list with a link to the maps app; verify with screen tests and a Maestro search flow

## 6. Appointment booking (spec: appointment-booking)

- [ ] 6.1 Backend: booking through `SchedulingPort` with slot-taken handling, a 10-minute hold for video slots with a release job, and listing upcoming and past appointments with status; verify with tests covering a booking race and hold expiry
- [ ] 6.2 Backend: reschedule and cancel with the 2-hour cutoff, starting a refund for prepaid bookings, and reminder jobs at 24 hours and 2 hours; verify with tests on cutoff boundaries and reminder scheduling
- [ ] 6.3 Mobile: slot picker, booking confirmation, appointments list, and reschedule and cancel flows; verify with screen tests and a Maestro booking flow
- [ ] 6.4 Mobile: push notification registration and device-token upload, with taps on a reminder opening the appointment; verify on a physical device with a test push

## 7. Bill payments (spec: bill-payments)

- [ ] 7.1 Backend: bills list and detail with the insurance-covered amount, gateway order creation with an idempotency key per bill, signed webhook handling, a reconciliation job, receipt PDF generation and refund status tracking; verify with tests for success, failure, a duplicate attempt and an unclear payment result
- [ ] 7.2 Mobile: bills screens, gateway checkout, the "Payment processing" state, receipt download and refund status; verify with screen tests and a sandbox payment on a device
- [ ] 7.3 Connect video-appointment prepayment (from 6.1) to the checkout; verify end to end that an unpaid hold is released and a paid hold is confirmed

## 8. Medical records (spec: medical-records)

- [ ] 8.1 Backend: lab reports with status and out-of-range flags, prescriptions, visit history and discharge summaries, PDF download endpoints, audit logging on every view and download, and a report-final notification job with no result values in the payload; verify with integration tests and an assertion on the push payload
- [ ] 8.2 Mobile: records screens, a PDF viewer, the share sheet and the "Order from pharmacy" and "Add to my medicines" actions; record screens use FLAG_SECURE on Android and are blurred in the iOS app switcher. Verify with screen tests and a manual screenshot check

## 9. Telehealth consultations (spec: telehealth-consultations)

- [ ] 9.1 Backend: video room creation through `VideoProvider` with recording off, participant tokens valid only in the join window (10 minutes before to 30 minutes after), a doctor no-show job at 15 minutes that offers a reschedule or refund, and saving the consultation outcome (e-prescription and notes); verify with tests for the join window, unauthorized tokens and no-show handling
- [ ] 9.2 Mobile: Expo development build with the video SDK config plugin, device check screen, waiting room, in-call UI and 60-second auto-reconnect; verify with a manual call between a device and the doctor web link, including a network drop test

## 10. Pharmacy orders (spec: pharmacy-orders)

- [ ] 10.1 Backend: catalog search, cart and order creation, a prescription-required check, prescription image upload, pharmacist verify and reject callbacks with a refund for rejected items, delivery-area check, status updates with notifications, and cancellation before packing; verify with integration tests for each status transition and rejection
- [ ] 10.2 Mobile: catalog search, cart (including pre-filling it from a prescription), prescription upload, choosing pickup or delivery, checkout and order tracking; verify with screen tests and a Maestro refill flow

## 11. Medication management (spec: medication-management)

- [ ] 11.1 Backend: medication list CRUD for each profile, the dose-log sync endpoint and an allergy-match check; verify with unit tests, including a case-insensitive ingredient match
- [ ] 11.2 Mobile: medication list screens, adding from a prescription, and local scheduled dose reminders with "Taken" and "Skip" actions that are rescheduled whenever the list changes and stop after the end date; verify with unit tests on the scheduling logic and an offline reminder check on a device
- [ ] 11.3 Mobile: 30-day adherence view and the low-supply refill alert (3 days or fewer) that links to a pharmacy order; verify with unit tests on the supply calculation

## 12. Insurance details (spec: insurance-details)

- [ ] 12.1 Backend: add policies with encrypted policy numbers and card image upload, verification status from `InsurancePort`, expiry handling, the coverage summary, claims and pre-authorization listing, query notifications and document upload; verify with integration tests, including the insurer-not-empanelled case
- [ ] 12.2 Mobile: policy add and list screens, the coverage view, the claims timeline and document upload, and the insurance split shown on bills; verify with screen tests

## 13. Hardening and release readiness

- [ ] 13.1 Add certificate pinning, check that no PHI is in persisted storage or push payloads, and run a dependency vulnerability scan; verify with a security checklist in `docs/security.md` with every item checked
- [ ] 13.2 Add feature flags for each capability served by the backend, plus a branch allow-list for the pilot; verify that turning off telehealth hides it in the app without a new build
- [ ] 13.3 Run the full Maestro suite end to end against the backend with mock adapters across all capabilities; verify that the suite passes on Android and iOS
- [ ] 13.4 Prepare EAS Build and Submit configs, the privacy policy, health-data declarations for the App Store and Play Store, and a legal and compliance review; verify that internal distribution builds install on test devices

## Workflow follow-up

- Swap mock adapters for production HIS adapters at the pilot branch once the interfaces from task 2.5 are available.
- Archive this change after review and the pilot sign-off.
