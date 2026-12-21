# Architecture

The app never talks to the hospital system directly. Every request goes through our NestJS backend on AWS, which checks it, logs it, and reaches the hospital system and partners only through swappable adapters. Today every adapter runs against made-up data, and no production cloud environment exists yet. The reasons behind each choice are in the [design decisions](../openspec/changes/add-wellness-hospital-mobile-app/design.md).

## The whole system, as planned for production

![The patient app and the doctor's browser reach a load balancer on AWS in Mumbai. The API and worker on ECS Fargate use PostgreSQL, Redis, S3, Secrets Manager and KMS, call partners through a NAT gateway, and will reach the hospital system over a site-to-site VPN that is not set up yet.](architecture.svg)

- **Solid lines** are written and tested in code. **The dashed red line** is the main open dependency: the link to the hospital system (HIS). **Dotted lines** are webhooks coming back in from partners.
- All of AWS here is Terraform in [`infra/app`](../infra/README.md), checked against a simulated AWS but not yet created in a real account.
- Video media flows directly between the patient app, the doctor's browser and the video provider. The backend only creates rooms and tokens.
- Medicine reminders are scheduled on the phone itself, so they work without a network.

## Inside the backend: features talk to ports, never to vendors

Each outside system sits behind a port (a TypeScript interface in `backend/src/integrations/ports`). An environment variable picks the adapter for each port at startup, as listed in `backend/.env.example`. With `APP_ENV=production`, the backend refuses to start if any port is still on the mock.

| Feature modules (NestJS)         | Ports (14)                       | Adapters                                                                     |
| -------------------------------- | -------------------------------- | ---------------------------------------------------------------------------- |
| auth, devices, profile, family   | HIS patient, scheduling, records | **Built:** a mock for every port, with made-up hospital data                 |
| doctors, branches, appointments  | billing, pharmacy, insurance     | **Built:** S3 file storage, S3 audit archive, ClamAV malware scanner         |
| records, uploads, payments       | payment gateway, video           | **To build:** HIS adapters (FHIR, REST or database views: see the HIS spike) |
| video and the doctor's page      | OTP, SMS, push                   | **To build:** Razorpay, Daily, SMS, Expo push                                |
| pharmacy, medications, insurance | file storage, audit archive      |                                                                              |
| notifications, privacy, support  | malware scanner                  |                                                                              |
| app-config, retention, audit     |                                  |                                                                              |

Shared underneath: PostgreSQL through Prisma, Redis for the BullMQ queues, code limits and slot holds, Zod contracts in `packages/contracts` shared with the app, an audit log of every record access, Pino logs with health data removed, and OpenTelemetry traces and metrics.

The app mirrors this: screens by feature in `mobile/src/features/<capability>`, TanStack Query for server data, Zustand for the session and the active profile, React Hook Form with the same Zod schemas, and tokens in the phone's secure storage.

## How a change reaches servers and phones

| Step               | What happens                                                                                                                                                                                    | Status                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Every pull request | GitHub Actions: lint, typecheck, unit and integration tests, the backend image build, Terraform validation, CodeQL, gitleaks and Dependabot                                                     | Built                                                          |
| Backend release    | The image goes to ECR, the migrate task runs, then ECS rolls out the new version and rolls back if it fails its health checks. Dev deploys automatically, staging and production after approval | To build (task 14.3)                                           |
| App release        | EAS Build makes development, staging and production apps, each with its own API; EAS Update ships signed JavaScript-only fixes ([app builds](app-builds.md))                                    | Profiles written; needs the hospital's Expo and store accounts |
| Demo               | One small server runs the API, PostgreSQL, Redis and Caddy for HTTPS with Docker Compose ([infra/demo](../infra/demo/README.md)). Made-up data only                                             | For tests                                                      |

## What is built and what is still planned

| Part                 | Today                                                                                               | Waits for                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Mobile app           | All patient features work on the Android emulator against mock data                                 | Tests on real phones and an iPhone                                              |
| Backend              | All features, 14 ports, mocks, S3 and ClamAV adapters, automatic tests                              | Real adapters for the HIS and partners                                          |
| Hospital system link | A mock HIS only                                                                                     | Interface details, test access and the VPN from hospital IT                     |
| Cloud (production)   | Terraform for dev, staging and production, validated                                                | AWS accounts in the hospital's name                                             |
| Security             | PIN and fingerprint, step-up checks, audit log, upload scanning, key rotation, `no-store` responses | App integrity checks, CloudTrail and GuardDuty, an independent penetration test |

When the design changes, update the picture too: `architecture.svg` is hand-written SVG, so it can be edited as text.
