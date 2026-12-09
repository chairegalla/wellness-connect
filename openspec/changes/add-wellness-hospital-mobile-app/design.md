# Design

## Context

The repository is greenfield: it holds only a README. See proposal.md (Why) for motivation, and the specs under `specs/` for the required behavior. The app must serve several hospital branches whose source of truth is an existing hospital information system (HIS). We do not yet know what interfaces that HIS exposes; candidates are HL7 FHIR, a vendor REST API and database views. The app handles protected health information (PHI) and payments, and has to run on iOS and Android from one codebase.

## Goals / Non-Goals

**Goals:**
- One React Native codebase for iOS and Android.
- A backend that hides the HIS and third-party vendors from the app, so that changing vendors or HIS interfaces does not require app releases.
- The app can be built end to end against a mock HIS before the real integration is ready.
- PHI is never stored unencrypted on the device or logged in plain text.

**Non-Goals:**
- Offline editing or sync. The app is online-first; only dose reminders and the last-viewed screens work offline.
- A multi-tenant setup for other hospital groups.
- The doctor-facing app. Doctors join video calls through a web link served by the video provider.

## Decisions

### 1. React Native with Expo (managed workflow and development builds) and TypeScript
The user chose this. Expo gives over-the-air (OTA) updates, EAS Build and Submit, and first-party modules: SecureStore, LocalAuthentication, Notifications and DocumentPicker.
- *Alternative:* bare React Native CLI. It gives more control but more native upkeep. Expo development builds still allow custom native modules, which the video SDK needs.

### 2. App architecture
- **Navigation:** Expo Router (file-based), with tabs for Home, Appointments, Records, Pharmacy and Profile.
- **Server state:** TanStack Query, for caching, retries and background refresh. **Client state:** Zustand, for the active profile, session and UI preferences.
- **Forms and validation:** React Hook Form with Zod. The backend uses the same Zod schemas, from a shared `packages/contracts` package.
- **Folders by feature:** `mobile/src/features/<capability>/` holds the screens, hooks and API client for each spec capability.
- *Alternative:* Redux Toolkit. It is heavier, and most of the state here is server state, which TanStack Query handles better.

### 3. Backend for frontend (BFF) built with Node.js, NestJS and PostgreSQL
A single API service that the app calls (`/v1/...`, JSON over HTTPS). It owns app-only data: accounts, sessions, family links, consents, medication lists, dose logs, device tokens, the payment ledger and the audit log. It reads hospital data (doctors, slots, records, bills, pharmacy, claims) through **integration adapters**.
- The monorepo uses npm workspaces: `mobile/`, `backend/` and `packages/contracts`.
- *Alternative:* the app calls the HIS directly. That is rejected: it would expose HIS credentials, tie releases to HIS changes and spread security logic across clients.
- *Alternative:* serverless functions. They were considered, but long-lived webhook handling, job scheduling and adapter connection pools are simpler in one service.

### 4. Ports and adapters for external systems
Each external dependency sits behind an interface: `HisPatientPort`, `SchedulingPort`, `RecordsPort`, `BillingPort`, `PharmacyPort`, `InsurancePort`, `PaymentGateway`, `VideoProvider`, `OtpSender` and `PushSender`. Each port has a **mock adapter**, seeded with realistic fixture data, and a production adapter. A config setting chooses the adapter for each port. This allows work to proceed before HIS access exists and supports contract tests.

### 5. Authentication
- OTP over SMS through `OtpSender`. OTPs are hashed and expire after 5 minutes. The attempt limits are those set in the patient-accounts spec.
- Sessions: a short-lived JWT access token (15 minutes) and a rotating refresh token (30-day sliding window) stored in Expo SecureStore. Refresh tokens are revocable on the server.
- The app lock (biometrics or PIN) runs on the device only, using expo-local-authentication. The PIN is stored as a salted hash in SecureStore.
- Every request names the active profile in an `X-Profile-Id` header. The backend checks that the profile belongs to the account on every request, in a guard. Profile checks never rely on the client.

### 6. Payments
Hosted checkout with a gateway that supports UPI, cards, net banking and wallets. Razorpay is the default choice for an Indian hospital group; it sits behind `PaymentGateway`, so it can be swapped. The flow is: the server creates the order, the app opens the gateway SDK, the gateway sends a signed webhook to the backend, and only then is the payment marked paid. Idempotency keys prevent duplicate payment (see decision 15). The app never sees card data, which keeps it out of PCI DSS scope.

### 7. Video consultations
A managed WebRTC provider SDK behind `VideoProvider`. The candidates are Daily, Twilio Video, Vonage and Agora; Daily is the default for its HIPAA BAA and its Expo-compatible React Native SDK. The backend mints room tokens for a single room, valid only inside the join window. Recording is turned off at the room level.

### 8. Notifications
Remote push goes through Expo Notifications, which uses FCM and APNs. It covers appointment reminders, report-ready alerts, order and claim updates and refund updates. Dose reminders are **local scheduled notifications**, so they work offline, and they are rescheduled whenever the medication list changes. Push payloads never carry PHI such as result values or diagnoses.

### 9. Scheduled work
The backend runs a job queue (BullMQ on Redis) for reminders, releasing held slots after 10 minutes, polling the HIS for report and claim status changes where webhooks are not available, and reconciling payment status.

### 10. Data protection
- TLS 1.2 or later everywhere, with certificate pinning in the app for the API domain.
- No PHI in AsyncStorage. The TanStack Query cache is held in memory, and only non-PHI preferences are persisted.
- PostgreSQL encrypted at rest. Sensitive columns, such as insurance policy numbers, use application-level encryption.
- The append-only audit log covers record views, downloads, profile links and consents.
- Logs are structured, and PHI is redacted before they are written.

### 11. Notification inbox and preferences
Every notification is written to a server-side `notifications` table first and then pushed, so the inbox does not depend on push delivery. Entries carry the target profile and a deep link, never PHI beyond what the push payload allows. Entries older than 90 days are deleted by a nightly job. Per-category preferences are stored per account and checked before a push is sent; inbox writes always happen. Account security messages bypass preferences.

### 12. App configuration endpoint
A public `GET /v1/app-config` endpoint returns the minimum supported and recommended app versions, the maintenance window, feature flags per capability and the pilot branch list. The app calls it at launch and on return to the foreground, and caches the last response so a launch without network still applies the version gate. The emergency number is bundled in the app as well as served here, so the emergency action works with no network.

### 13. Sensitive results and record release
Each report from `RecordsPort` carries a category. Categories on the configured sensitive list are returned without result values and with status "Awaiting doctor review" until the HIS reports a release flag set by the ordering doctor. If the HIS cannot provide a release flag (to confirm in task 2.5), the fallback is to keep sensitive reports out of the app entirely and show "Collect from your doctor".

### 14. Data rights jobs
Data export and account deletion run as BullMQ jobs. Export builds a ZIP of JSON and PDF files in private object storage and serves it through a signed URL that expires after 7 days. Deletion disables the account at once, cancels upcoming bookings and open orders with refunds, removes family links, and a job 30 days later erases app-only data. Audit and payment ledger rows are kept for their legal retention period with the account reference pseudonymized.

### 15. Payments with partial amounts
Because bills can be paid in part, the idempotency key is per payment attempt, not per bill, and the backend allows only one payment attempt in progress per bill at a time. This keeps the "no duplicate payment" rule from the bill-payments spec while allowing several partial payments.

### 16. Testing approach
- **Mobile:** Jest with React Native Testing Library for screens and hooks, and Maestro for end-to-end flows against the mock backend.
- **Backend:** Jest unit tests, plus integration tests against PostgreSQL and Redis in Docker (Testcontainers) with mock adapters.
- **Contracts:** shared Zod schemas, plus contract tests for each adapter port.

## Risks / Trade-offs

- [HIS interface unknown or limited] → Ports and adapters with mocks unblock development. The HIS integration spike is scheduled early in the tasks.
- [Double booking because HIS slot data is stale] → Slots are always reserved through the HIS at confirmation, and a "slot taken" response is handled as the appointment-booking spec requires.
- [Unclear payment results] → Webhook-driven status, an idempotency key per payment attempt, one attempt in progress per bill, and a reconciliation job.
- [Sensitive results shown before a doctor discusses them] → The release-flag rule in decision 13, with the fallback of keeping sensitive reports out of the app if the HIS has no release flag.
- [Telemedicine rule breaches] → Consent recorded before every video consultation, and doctor-confirmed identity before an e-prescription, as the telehealth spec requires. The legal review checks these against the Telemedicine Practice Guidelines.
- [PHI leaking through push notifications, logs or screenshots] → Payloads without PHI, log redaction, and the platform screenshot block on record screens for Android (FLAG_SECURE). On iOS, record screens are blurred in the app switcher.
- [Regulatory exposure: DPDP Act or HIPAA, and telemedicine guidelines] → Consent capture, the audit log, data minimization and a provider with a BAA. A legal review is listed as a pre-launch task.
- [Expo limits for native SDKs] → Expo development builds with config plugins. If needed, fall back to prebuild (bare workflow) without rewriting the app.
- [Large scope for a first release] → Tasks are ordered so that accounts, the doctor directory and appointment booking can ship as an internal milestone first.

## Migration Plan

This is a new product, so there is no data migration. Rollout:
1. Internal build with mock adapters (EAS internal distribution).
2. Pilot at one branch with production HIS adapters, behind a branch allow-list.
3. Rollout to all branches through the store release.

Rollback: Expo OTA updates can revert JS-only changes. Per-capability feature flags served by the backend can hide a feature (for example, telehealth) without a new app release.

## Open Questions

- Which payment gateway and video provider will be contracted? The defaults above sit behind ports, so a different choice does not change the tasks.
- What are the exact cancellation and refund policy windows per branch? The specs set default values, and these can be changed later in configuration.
- What is the delivery radius for each branch pharmacy? It is configuration data.
- Which app languages are needed beyond English? The internationalization (i18n) setup is included, so adding translations later does not change the plan.
- Which report categories count as sensitive, and does the HIS record a doctor's release of a report? The answer decides between the release flag and the fallback in decision 13.
- Is the no-refund rule for patient no-shows acceptable to the hospital group? The specs keep the fee by default.
- What are each branch's delivery fee, free-delivery threshold and minimum order value, and the minimum partial payment amount? These are configuration data.
- Who is the grievance officer, and what response time is promised? This is needed for the help section before launch.
- What emergency and ambulance number should the app dial: one for the whole group, or one per city? The app bundles the number and the config endpoint can update it.
