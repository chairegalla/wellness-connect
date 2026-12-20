# Design

## Context

The repository is greenfield: it holds only the empty monorepo structure. See proposal.md (Why) for motivation, and the specs under `specs/` for the required behavior. The app must serve several hospital branches whose source of truth is an existing hospital information system (HIS). We do not yet know what interfaces that HIS exposes; candidates are HL7 FHIR, a vendor REST API and database views. The app handles protected health information (PHI) and payments, and has to run on iOS and Android from one codebase.

Wellness Hospitals is based in Hyderabad. Its website lists 7 hospitals, all in Telangana: Ameerpet (Lal Bungalow, the main branch), Ameerpet (Leela Nagar), Begumpet, Hastinapuram, Kompally, Nizamabad and Sangareddy. Emergency care is open 24 hours at each. The HIS stays the source of the branch list, so a new branch needs no app release.

## Goals / Non-Goals

**Goals:**
- One React Native codebase for iOS and Android.
- A backend that hides the HIS and third-party vendors from the app, so that changing vendors or HIS interfaces does not require app releases.
- The app can be built end to end against a mock HIS before the real integration is ready.
- PHI is never stored unencrypted on the device or logged in plain text.

**Non-Goals:**
- Offline editing or sync. The app is online-first; only dose reminders and the last-viewed screens work offline.
- A multi-tenant setup for other hospital groups.
- The doctor-facing app. Doctors get a link to one small web page of the backend for each video consultation (decision 7); the call itself opens in the web client of the video provider.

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
Each external dependency sits behind an interface: `HisPatientPort`, `SchedulingPort`, `RecordsPort`, `BillingPort`, `PharmacyPort`, `InsurancePort`, `PaymentGateway`, `VideoProvider`, `OtpSender`, `SmsSender`, `PushSender` and `FileStorage`. Each port has a **mock adapter**, seeded with realistic fixture data, and a production adapter. A config setting chooses the adapter for each port. This allows work to proceed before HIS access exists and supports contract tests.

### 5. Authentication
- OTP over SMS through `OtpSender`. OTPs are hashed and expire after 5 minutes. The attempt limits are those set in the patient-accounts spec.
- Sessions: a short-lived JWT access token (15 minutes) and a rotating refresh token (30-day sliding window) stored in Expo SecureStore. Refresh tokens are revocable on the server.
- The app lock (biometrics or PIN) runs on the device only, using expo-local-authentication. The PIN is stored as a salted hash in SecureStore.
- Every request names the active profile in an `X-Profile-Id` header. The backend checks that the profile belongs to the account on every request, in a guard. Profile checks never rely on the client. A request for any other profile gets a 403 that does not say whether the profile exists.
- Adding a family member looks up hospital records only by numbers that were proven: the account holder's, and a number whose owner entered an OTP. A child also needs the account holder's OTP as guardian consent.

### 6. Payments
Hosted checkout with a gateway that supports UPI, cards, net banking and wallets. Razorpay is the default choice for an Indian hospital group; it sits behind `PaymentGateway`, so it can be swapped. The flow is: the server creates the order, the app opens the gateway SDK, the gateway sends a signed webhook to the backend, and only then is the payment marked paid. Idempotency keys prevent duplicate payment (see decision 15). The app never sees card data, which keeps it out of PCI DSS scope.

### 7. Video consultations
A managed WebRTC provider SDK behind `VideoProvider`. The candidates are Daily, Twilio Video, Vonage and Agora; Daily is the default for its HIPAA BAA and its Expo-compatible React Native SDK. The backend mints room tokens for a single room, valid only inside the join window. Recording is turned off at the room level.

The page for the doctor (`backend/src/video/doctor-page/`) is plain HTML, CSS and JavaScript without a build step, served by the API itself. So it needs no hosting of its own and no CORS, and a strict content security policy lets it load nothing from elsewhere. The key of the link is behind a `#`, so it is in no request address or log.

### 8. Notifications
Remote push goes through Expo Notifications, which uses FCM and APNs. It covers appointment reminders, report-ready alerts, order and claim updates and refund updates. Dose reminders are **local scheduled notifications**, so they work offline, and they are rescheduled whenever the medication list changes. Push payloads never carry PHI such as result values or diagnoses.

### 9. Scheduled work
The backend runs a job queue (BullMQ on Redis) for reminders, releasing held slots after 10 minutes, polling the HIS for report and claim status changes where webhooks are not available, and reconciling payment status.

### 10. Data protection
- TLS 1.2 or later everywhere, with certificate pinning in the app for the API domain.
- No PHI in AsyncStorage. The TanStack Query cache is held in memory, and only non-PHI preferences are persisted.
- PostgreSQL encrypted at rest. Sensitive columns, such as insurance policy numbers, use application-level encryption.
- The append-only audit log covers record views, downloads, profile links and consents.
- Logs are structured, and PHI is redacted before they are written. The filter runs on each finished log line, by field name and by pattern (mobile numbers, emails, tokens, hospital IDs), and request headers, query strings and bodies are never logged. A name typed into a free-text message cannot be detected, so code logs IDs, not names.

### 11. Notification inbox and preferences
Every notification is written to a server-side `notifications` table first and then pushed, so the inbox does not depend on push delivery. Entries carry the target profile and a deep link, never PHI beyond what the push payload allows. Entries older than 90 days are deleted by a nightly job. Per-category preferences are stored per account and checked before a push is sent; inbox writes always happen. Account security messages bypass preferences.

### 12. App configuration endpoint
A public `GET /v1/app-config` endpoint returns the minimum supported and recommended app versions, the maintenance window, feature flags per capability and the pilot branch list. The app calls it at launch and on return to the foreground, and caches the last response so a launch without network still applies the version gate. The emergency number is bundled in the app as well as served here, so the emergency action (the group number, +91 95595 51955) works with no network.

### 13. Sensitive results and record release
Each report from `RecordsPort` carries a category. Categories on the configured sensitive list are returned without result values and with status "Awaiting doctor review" until the HIS reports a release flag set by the ordering doctor. If the HIS cannot provide a release flag (to confirm in task 2.5), the fallback is to keep sensitive reports out of the app entirely and show "Collect from your doctor".

### 14. Data rights jobs
Data export and account deletion run as BullMQ jobs. Export builds a ZIP with a readable HTML page and the same data as JSON, in private object storage. The patient can download it for 7 days. Each download needs an OTP and gets its own signed URL that lasts 10 minutes, because anyone with the URL can open the file. Deletion disables the account at once, cancels upcoming bookings and open orders with refunds, removes family links, and a job 30 days later erases app-only data. Audit and payment ledger rows are kept for their legal retention period with the account reference pseudonymized.

### 15. Payments with partial amounts
Because bills can be paid in part, the idempotency key is per payment attempt, not per bill, and the backend allows only one payment attempt in progress per bill at a time. This keeps the "no duplicate payment" rule from the bill-payments spec while allowing several partial payments.

### 16. Testing approach
- **Mobile:** Jest with React Native Testing Library for screens and hooks, and Maestro for end-to-end flows against the mock backend.
- **Backend:** Vitest unit tests (compiled with SWC so NestJS decorator metadata is emitted), plus integration tests against PostgreSQL and Redis in Docker (Testcontainers) with mock adapters. NestJS 12 is ESM-only, and its official starter uses Vitest; Jest remains the runner for the mobile app (Expo's standard).
- **Contracts:** shared Zod schemas, plus contract tests for each adapter port.

### 17. Data storage and access
- **PostgreSQL** holds all app-owned data. It suits relational data (accounts, profiles, appointments, payments) and gives strict transactions for money and consent records. Clinical data stays in the HIS and is read through the ports, not copied.
- **Prisma** is the ORM, with Prisma Migrate for schema migrations. It gives type-safe queries that match the TypeScript codebase. The version is pinned to the latest stable 7.x, because npm's default tag points at the 8.0 release candidate. Prisma Migrate only goes forward, so each migration folder also has a `down.sql`, run by `npm run db:down`. Rules that Prisma cannot express, such as one pending payment per bill and the append-only audit log, are written in the migration SQL.
- **Redis** backs BullMQ, slot holds and OTP rate limits. Nothing in Redis is the only copy of any data.
- **Object storage** (S3) holds PDFs, prescription and card uploads, and data exports. Buckets are private, encrypted with a managed key, and files are served only through short-lived signed URLs.
- *Alternative:* a document database such as MongoDB. Rejected: the data is relational and payments need multi-row transactions.
- *Alternative:* TypeORM. It is NestJS's traditional pairing, but its typing is weaker and its migrations need more care.

### 18. Monitoring and crash reporting
- **Backend:** structured JSON logs and OpenTelemetry traces and metrics, sent to CloudWatch, so slow or failing HIS and vendor calls show up per port. Alarms cover error rate, latency, queue backlog, failed webhooks and database health.
- **Mobile:** Sentry for crashes and performance, with a `beforeSend` filter that removes PHI, request bodies and screen text. Reports are rebuilt from an allowlist of safe fields. Native crashes bypass `beforeSend`, so breadcrumbs are filtered as they are recorded, and no user, tag or context data is attached.
- Health data is redacted before anything is logged or sent to a monitoring service (see decision 10).

### 19. Hosting
The default is **AWS in the Mumbai region (ap-south-1)**, so that patient data stays in India, with **Hyderabad (ap-south-2)** for disaster recovery. Azure Central India or Google Cloud Mumbai are equal alternatives if the hospital group already uses them; the design depends only on managed containers, PostgreSQL, Redis and object storage.

| Part | Service |
|---|---|
| API and job workers | ECS on Fargate: separate services for the API and the BullMQ workers, at least 2 tasks each across 2 availability zones in production |
| PostgreSQL | RDS for PostgreSQL, Multi-AZ, encrypted, automated backups with point-in-time restore |
| Redis | ElastiCache, Multi-AZ in production |
| Files | S3 with KMS encryption, versioning and blocked public access |
| Secrets | Secrets Manager for gateway keys, HIS credentials, JWT signing keys and video provider keys |
| Edge | Application Load Balancer with AWS WAF (rate limiting and managed rule sets) |
| HIS connection | Site-to-site VPN to the hospital data centre, moving to Direct Connect if traffic needs it |
| Infrastructure as code | Terraform, one module set applied per environment |

- Backups are copied to the disaster-recovery region. Targets: a recovery point of 15 minutes or less and a recovery time of 4 hours or less.
- *Alternative:* Kubernetes (EKS). Rejected for the first release: it needs more operations work than one API and one worker service justify.
- *Alternative:* hosting on the hospital's own servers. Possible if the hospital group requires it, but managed failover, backups and patching would then be the hospital IT team's work.

### 20. Environments and delivery
| Environment | Purpose | Adapters | Payments |
|---|---|---|---|
| Local | Development on a laptop with Docker Compose | Mock | Mock |
| Dev | Deployed on every merge to `main` | Mock | Mock |
| Staging | QA and pilot rehearsal; mirrors production | Test HIS | Gateway sandbox |
| Production | Live patients | Production HIS | Live gateway |

- Each environment has its own AWS account, database, secrets and API domain. Production data is never copied to lower environments.
- **Backend delivery:** GitHub Actions builds a container image, pushes it to ECR and deploys to dev automatically, and to staging and production on manual approval. Database migrations run as a separate step before the new version starts.
- **Mobile delivery:** an EAS build profile and EAS Update channel per environment (`development`, `staging`, `production`), each pointing at its own API domain, so a test build can never reach production. Store releases go through EAS Submit.

### 21. Security controls
The `security-privacy` spec sets the required behavior; this is how it is built. The baseline is OWASP MASVS level 2 for the app and the OWASP API Security Top 10 for the backend.

| Spec requirement | How |
|---|---|
| Device and app integrity | Play Integrity API (Android) and App Attest (iOS) through an Expo config plugin. The app sends an attestation token at sign-in and on token refresh; the backend verifies it. Root and jailbreak signals come from the same checks. |
| Signed app updates | EAS Update code signing; the private key is kept in Secrets Manager and used only by the release pipeline. |
| Verified links | Android App Links and iOS Universal Links with `assetlinks.json` and `apple-app-site-association` served from the API domain. |
| Active sessions, new-device alerts | A `sessions` table with device ID, model, coarse location from the IP address and last activity. |
| Re-authentication | `expo-local-authentication` in the app; the backend accepts a short-lived step-up token issued after the check for the listed endpoints. |
| Stolen session detection | Refresh tokens belong to a token family; presenting a used token revokes the whole family and every session of the account. |
| OTP abuse protection | Redis rate-limit counters per number, device ID and IP address; the SMS Retriever API on Android and one-time-code autofill on iOS. |
| Access checks on every record | A NestJS guard and a repository layer that always filter by the account's linked profile IDs, plus automated tests that request other profiles' IDs for every endpoint. |
| Safe file uploads | The API keeps an upload in memory while ClamAV scans it, then saves photos anew without metadata. Only then is it stored or passed on. A harmful file goes to a separate quarantine area that no code reads. This replaces the earlier plan of presigned URLs and a scanning worker: files are at most 10 MB, and the patient learns at once that another file is needed. |
| Tamper-proof audit trail | Audit rows are streamed to an S3 bucket with Object Lock in compliance mode (3-year retention); read access only through a separate IAM role. |
| Encryption and key management | AWS KMS customer-managed keys for RDS, S3, ElastiCache and Secrets Manager; JWT signing keys rotated yearly with a key ID in each token. |
| Monitoring and breach response | CloudTrail, GuardDuty and Security Hub, and CloudWatch alarms on the application's security events. An incident response runbook in `docs/incident-response.md` covers CERT-In and DPDP reporting. Logs are kept in the Mumbai region for 180 days or more. |
| Data retention | A nightly BullMQ retention job driven by a retention table in configuration. |
| Third-party code | A CI check that fails if a dependency on a deny list (ad and tracking SDKs) is added; Sentry and analytics run with PHI filters. |
| Staff and system access | AWS IAM Identity Center with multi-factor sign-in; production database access only through a time-limited, approved role, with session logging. |

Security testing in CI: CodeQL for code scanning, `npm audit` and Dependabot for dependencies, and gitleaks for committed secrets. An independent penetration test by a CERT-In empanelled auditor is done before launch.

## Risks / Trade-offs

- [HIS interface unknown or limited] → Ports and adapters with mocks unblock development. The HIS integration spike is scheduled early in the tasks.
- [Network link to the HIS is slow to arrange] → The VPN to the hospital data centre needs the hospital IT team, so it is requested at the same time as the HIS spike (task 2.5), not at the pilot.
- [Cloud costs higher than expected] → Dev and staging use single-AZ, smallest-size databases and scale to zero outside working hours. Production sizing is reviewed after the pilot.
- [Double booking because HIS slot data is stale] → Slots are always reserved through the HIS at confirmation, and a "slot taken" response is handled as the appointment-booking spec requires.
- [Unclear payment results] → Webhook-driven status, an idempotency key per payment attempt, one attempt in progress per bill, and a reconciliation job.
- [Sensitive results shown before a doctor discusses them] → The release-flag rule in decision 13, with the fallback of keeping sensitive reports out of the app if the HIS has no release flag.
- [Telemedicine rule breaches] → Consent recorded before every video consultation, and doctor-confirmed identity before an e-prescription, as the telehealth spec requires. The legal review checks these against the Telemedicine Practice Guidelines.
- [PHI leaking through push notifications, logs or screenshots] → Payloads without PHI, log redaction, and the platform screenshot block on record screens for Android (FLAG_SECURE). On iOS, record screens are blurred in the app switcher.
- [Regulatory exposure: DPDP Act or HIPAA, and telemedicine guidelines] → Consent capture, the audit log, data minimization and a provider with a BAA. A legal review is listed as a pre-launch task.
- [Attestation blocks genuine patients, for example on older or custom Android devices] → Attestation results are logged for 2 weeks in staging and the pilot before requests are rejected, and a rejected device gets a clear message with the branch phone number.
- [Security controls slow down patients] → Re-authentication is needed only for the listed sensitive actions and is remembered for 5 minutes.
- [Expo limits for native SDKs] → Expo development builds with config plugins. If needed, fall back to prebuild (bare workflow) without rewriting the app.
- [Large scope for a first release] → Tasks are ordered so that accounts, the doctor directory and appointment booking can ship as an internal milestone first.

## Migration Plan

This is a new product, so there is no data migration. Rollout:
1. Internal build with mock adapters (EAS internal distribution).
2. Pilot at one branch with production HIS adapters, behind a branch allow-list.
3. Rollout to all branches through the store release.

Rollback: Expo OTA updates can revert JS-only changes. Per-capability feature flags served by the backend can hide a feature (for example, telehealth) without a new app release.

## Open Questions

- Does the hospital group already use a cloud provider, or require hosting on its own servers? Decision 19 defaults to AWS Mumbai; the answer may change the provider but not the shape of the design.
- Should the app later integrate with ABDM (ABHA health IDs and record sharing with other providers)? It is out of scope for the first release, but would be a new capability.
- Which payment gateway and video provider will be contracted? The defaults above sit behind ports, so a different choice does not change the tasks.
- What are the exact cancellation and refund policy windows per branch? The specs set default values, and these can be changed later in configuration.
- What is the delivery radius for each branch pharmacy? It is configuration data.
- Which app languages are needed beyond English? The internationalization (i18n) setup is included, so adding translations later does not change the plan.
- Which report categories count as sensitive, and does the HIS record a doctor's release of a report? The answer decides between the release flag and the fallback in decision 13.
- Is the no-refund rule for patient no-shows acceptable to the hospital group? The specs keep the fee by default, which fits the website's terms: a missed slot counts as used.
- What are each branch's delivery fee, free-delivery threshold and minimum order value, and the minimum partial payment amount? These are configuration data.
- What is the grievance officer's name? The website's privacy policy gives the role (Head of Patient Relations & Data Privacy), the email address, and a reply within 48 hours with a resolution within 30 days. The help section also has to show the name.
- Should the app support the Wellness ONE family health card? The website offers members discounts on consultations, tests, pharmacy and inpatient bills, for up to 8 family members. The specs cover neither membership nor its discounts, and limit an account to 6 family members.
- Should the app cover government and employer health schemes (the website lists 20, such as CGHS and EHS) as well as insurers? The insurance spec covers insurers only.
- Should an account holder be able to nominate someone to use their data rights after death or incapacity? The website's privacy policy promises this, and the specs do not cover it.
- How should app and website bookings work together? The website already takes bookings with an OTP, including video consultations, so both must use the same slots.
