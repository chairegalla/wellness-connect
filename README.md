# Wellness Connect

Patient mobile app and backend for the Wellness Hospital Group. Requirements, design and tasks live in [`openspec/`](openspec/); screen wireframes in [`wireframes/`](wireframes/).

## Local development

**Prerequisites:** Node.js 24 (the version in `.node-version`), Docker Desktop, and Android Studio with an emulator (or the Expo Go app on a phone).

```sh
npm install                    # install all workspaces

cp backend/.env.example backend/.env     # local connection settings
docker compose up -d           # start PostgreSQL and Redis
npm run db:deploy --workspace backend    # create or update the database tables
npm run start:dev --workspace backend   # API on http://localhost:3000 (GET /health)

npm run android --workspace mobile      # start the app on the Android emulator
```

Stop the databases with `docker compose stop` (data is kept).

**Checks:** `npm run lint`, `npm run typecheck` and `npm test` at the root. `npm run test:integration --workspace backend` tests the database in a temporary Docker container.

If the app cannot reach the API on the emulator, run `adb reverse tcp:3000 tcp:3000` and start the app with `EXPO_PUBLIC_API_URL=http://127.0.0.1:3000`. With `OTP_MOCK_PRINT=true` in `backend/.env`, sign-in codes appear in the backend's terminal.

**App test on the emulator:** `npm run e2e --workspace mobile` registers a new patient, finds a doctor, signs out and signs in again. It needs [Maestro](https://maestro.mobile.dev) in `~/.maestro`; the steps to take first are at the top of `mobile/maestro/run.mjs`.

**Outside systems** (hospital system, payments, SMS and so on) use mock data unless configured otherwise. See [docs/his-integration.md](docs/his-integration.md).

**Signing in, sessions, the app lock and account changes** are explained in [docs/auth.md](docs/auth.md).

**How the parts fit together** is drawn in [docs/architecture.md](docs/architecture.md).

**The cloud setup** (Terraform for AWS in Mumbai) is explained in [infra/README.md](infra/README.md).

**Builds for testers and the app stores** are explained in [docs/app-builds.md](docs/app-builds.md).

**Changing the database:** edit `backend/prisma/schema.prisma`, then run `npm run db:migrate --workspace backend`. Add a `down.sql` beside the new `migration.sql` that undoes it; a test fails without one. `npm run db:down --workspace backend` rolls back the last migration and deletes the data in the tables it drops.

| Folder                | What it is                                  |
| --------------------- | ------------------------------------------- |
| `mobile/`             | React Native app (Expo SDK 58, Expo Router) |
| `backend/`            | API service (NestJS 12, ESM, Vitest)        |
| `infra/`              | Cloud setup (Terraform, AWS)                |
| `packages/contracts/` | Shared request and response schemas         |

**Security checks** run on every pull request and every Monday (`.github/workflows/security.yml`): CodeQL, `npm audit` (fails from severity "high"), gitleaks over all commits, and `npm run check:packages`, which fails for advertising and tracking packages. If a secret is found, replace the secret itself first: taking it out of the code is not enough, because it stays in the history.
