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

**Outside systems** (hospital system, payments, SMS and so on) use mock data unless configured otherwise. See [docs/his-integration.md](docs/his-integration.md).

**Changing the database:** edit `backend/prisma/schema.prisma`, then run `npm run db:migrate --workspace backend`. Add a `down.sql` beside the new `migration.sql` that undoes it; a test fails without one. `npm run db:down --workspace backend` rolls back the last migration and deletes the data in the tables it drops.

| Folder                | What it is                                  |
| --------------------- | ------------------------------------------- |
| `mobile/`             | React Native app (Expo SDK 58, Expo Router) |
| `backend/`            | API service (NestJS 12, ESM, Vitest)        |
| `packages/contracts/` | Shared request and response schemas         |
