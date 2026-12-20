# Builds of the app

`mobile/eas.json` describes three builds. Each is an app of its own on the phone, so all three can be installed together, and each gets updates from its own channel.

| Profile       | App on the phone           | Installed from      | Settings on expo.dev |
| ------------- | -------------------------- | ------------------- | -------------------- |
| `development` | Wellness Connect (Dev)     | A link for the team | `development`        |
| `staging`     | Wellness Connect (Staging) | A link for the team | `preview`            |
| `production`  | Wellness Connect           | The app stores      | `production`         |

`mobile/app.config.ts` stops a build that has no `https://` address of an API. It cannot know whether the address is the right one, so check that when you enter it.

None of these builds has been made yet: that needs the hospital's Expo account.

## Before the first build

1. Create an Expo account for the hospital, and run `npx eas-cli init` in `mobile/`. It writes the ID of the project.
2. Enter `EXPO_PUBLIC_API_URL` for each of the three environments, for example `npx eas-cli env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://... --visibility plaintext`. Enter `EXPO_PUBLIC_SENTRY_DSN` in the same way. They are built into the app, so never put secrets there.
3. Until there is a Sentry project, set `SENTRY_DISABLE_AUTO_UPLOAD=true` too, or the build fails when it uploads its source maps.
4. Install `expo-updates` and run `npx eas-cli update:configure`. Updates must be signed before the first release (task 15.6).
5. Register all three app IDs with Firebase, or push messages reach only some of the builds.

Then run `npx eas-cli build --profile staging`.

**To finish task 14.4:** install the staging build, use it, and check in the server logs that only the staging API was called.
