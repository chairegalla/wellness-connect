# Wellness Connect

Patient mobile app and backend for the Wellness Hospital Group. Requirements, design and tasks live in [`openspec/`](openspec/); screen wireframes in [`wireframes/`](wireframes/).

## Local development

**Prerequisites:** Node.js 22 or later, Docker Desktop, and Android Studio with an emulator (or the Expo Go app on a phone).

```sh
npm install                    # install all workspaces

docker compose up -d           # start PostgreSQL and Redis
npm run start:dev --workspace backend   # API on http://localhost:3000 (GET /health)

npm run android --workspace mobile      # start the app on the Android emulator
```

Stop the databases with `docker compose stop` (data is kept). `cp backend/.env.example backend/.env` gives the local connection settings.

**Checks:** `npm run lint`, `npm run typecheck` and `npm test` at the root.

| Folder                | What it is                                  |
| --------------------- | ------------------------------------------- |
| `mobile/`             | React Native app (Expo SDK 58, Expo Router) |
| `backend/`            | API service (NestJS 12, ESM, Vitest)        |
| `packages/contracts/` | Shared request and response schemas         |
