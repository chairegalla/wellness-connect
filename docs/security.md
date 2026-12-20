# Security and data protection

What the people who run the system need to know. How patients sign in, and when the app asks for the PIN again, is in [auth.md](auth.md). How uploads are checked is in [his-integration.md](his-integration.md#uploaded-files).

## The audit log

Views, downloads, changes and refused requests are written to the `audit_log` table. The database refuses to change or delete its rows.

Every minute a job copies new rows to write-once storage (`backend/src/audit-archive/`), so that even someone with full access to the database cannot hide anything. The files are in `audit/<year>/<month>/<day>/`, with one JSON object per line. `audit_archive_batches` lists them with the rows in each. A row is copied after 5 minutes. If a copy fails, the next run goes on with the same rows.

**Before going live:**

- Terraform creates the bucket with **Object Lock** and gives the backend the rights below, in production only ([infra/README.md](../infra/README.md)). The default mock keeps the files in memory only. Each file is locked for 3 years in compliance mode: nobody can delete it earlier, **not even AWS support or the owner of the account**. So use another bucket for tests.
- The role of the backend needs `s3:PutObject` and `s3:PutObjectRetention` on it, and nothing else.
- Reading it needs a role of its own, for named security and compliance staff, with CloudTrail data events on the bucket to record each access (task 15.10). Name them in `audit_readers`.

A "Job failed" line of the queue `audit-archive` in the server log needs a person if it goes on for an hour, and there is an alarm for it.

## How long data is kept

A job deletes old data at 2:30 every night and logs how much it was. The periods are in `RETENTION_DAYS` in `backend/src/retention/retention.service.ts`.

| Data                                      | Kept for                                      | Deleted by           |
| ----------------------------------------- | --------------------------------------------- | -------------------- |
| One-time codes, and what limits them      | At most an hour                               | Redis                |
| Notification inbox                        | 90 days                                       | The nightly job      |
| Problem reports                           | 1 year                                        | The nightly job      |
| Signed-in devices                         | 1 year after they were signed out, or ran out | The nightly job      |
| A person whom no account is linked to     | 30 days after the last link ended             | The nightly job      |
| Files of a data export                    | 7 days                                        | The hourly sweep     |
| Uploaded prescriptions that no order used | 1 day                                         | The pharmacy sweep   |
| App data of a deleted account             | 30 days                                       | The deletion job     |
| Uploads with malware                      | 30 days                                       | A rule on the bucket |
| Payments, refunds and the audit log       | As the law requires, without names            | Nobody yet           |

A person is not erased while a medicine order is on its way or a payment is open. Hospital records are never deleted: they belong to the hospital system.

## Changing the key for tokens

The app gets two kinds of short-lived tokens, signed with `JWT_SECRET`. Each one names its key, so the key can be changed without signing anyone out. Do this once a year. Wait until every server runs the new settings before the next step.

1. Make a new secret: `openssl rand -base64 48`.
2. Put it into `JWT_OTHER_SECRETS` and deploy. Every server now accepts it.
3. Swap the two: the new one in `JWT_SECRET`, the old one in `JWT_OTHER_SECRETS`. Deploy. New tokens use the new key.
4. After 15 minutes, when the last old token has expired, empty `JWT_OTHER_SECRETS` and deploy.

If the key was **stolen**, put a new one into `JWT_SECRET` at once and keep nothing in `JWT_OTHER_SECRETS`. The app notices that its tokens no longer work and gets new ones by itself. A test goes through these steps (`token.service.spec.ts`).

## Alerts

These lines in the server log begin with "Security:" and are in the audit log too, except the last two. In the cloud each has an alarm, which sends an e-mail to `alarm_emails` (`infra/app/modules/monitoring`). A test fails when a new line has none. **Until the cloud setup has been created, nobody is told.** What to do is in [incident-response.md](incident-response.md).

| In the audit log              | Meaning                                                              | Alarm when             |
| ----------------------------- | -------------------------------------------------------------------- | ---------------------- |
| `record.bulk_access`          | One account opened over 100 different records within an hour         | Every time             |
| `session.token_reused`        | A sign-in was used twice, so it may have been stolen                 | Every time             |
| `upload.malware_found`        | An upload had malware in it                                          | Every time             |
| `otp.bulk_requests_blocked`   | A device or address asked for codes for many numbers                 | Every time             |
| `record.access_denied`        | Someone asked for a record that is not theirs, or is not there       | Over 20 within an hour |
| `profile.access_denied`       | Someone asked for a person whom their account is not linked to       | Over 20 within an hour |
| `session.too_many_wrong_pins` | Five wrong PINs                                                      | Over 20 within an hour |
| None                          | A payment webhook had a wrong signature                              | Over 5 within an hour  |
| None                          | Someone used a wrong or old link of a doctor to a video consultation | Over 20 within an hour |

## What stays on the phone

Answers of the API are kept in memory only, and each one forbids the phone to cache it. Everything the app saves is in this table. ESLint refuses any other kind of storage.

| On the phone                                    | Where                                | Until                                           |
| ----------------------------------------------- | ------------------------------------ | ----------------------------------------------- |
| Sign-in, PIN hash, answers to dose reminders    | Encrypted by the phone (SecureStore) | Sign-out                                        |
| Language, app settings, a random ID             | Encrypted by the phone (SecureStore) | The app is removed                              |
| One opened or shared PDF                        | The app's cache folder               | The app starts or locks, the next PDF, sign-out |
| Photos and PDFs picked for an upload            | The app's cache folder               | Sent, the app starts, sign-out                  |
| Dose reminders, with the names of the medicines | The phone's list of reminders        | Shown, or sign-out                              |

**Dose reminders are the one exception to "never unencrypted".** They have to work without a network, so the phone itself needs their text. On Android it is in the app's private folder, which only the encryption of the phone protects. The auditor should confirm that this is acceptable (task 16.3).

The app takes no part in Android's cloud backup (`allowBackup`), or the reminders would be copied to the patient's Google account. Some phones still copy them when the patient moves directly to a new phone.

## What push messages say

Push messages pass through Google, Apple and Expo, and are shown on locked phones. They never have results, diagnoses, medicines or messages from the hospital's staff. Besides the text they carry only the screen to open and IDs. Some do have:

- the name of the patient, and for a new report the **name of the test**, as the specification asks. Sensitive tests, such as HIV, are not named.
- the doctor, branch and time of an appointment, and amounts of money.
- the pickup code of a medicine order.

The legal review (task 16.4) should confirm that the name of a test may be in there.

## Checklist for the app

The controls of [OWASP MASVS](https://mas.owasp.org/MASVS/) version 2, with what was found by reading the code. It does not replace the test by an independent auditor (task 16.3).

| Control      | State    | How                                                                                                                                                                                     |
| ------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STORAGE-1    | Partly   | The table above. Open: the auditor's view on dose reminders                                                                                                                             |
| STORAGE-2    | Done     | No cache, no backup, no logs; crash reports have an allowlist of fields                                                                                                                 |
| CRYPTO-1     | Partly   | SecureStore, SHA-256 and random numbers of `expo-crypto`. Open: the auditor's view on the PIN, a salted hash of 4 digits that is quick to guess if the encrypted storage is ever broken |
| CRYPTO-2     | Done     | Keys are made and kept by the phone. The app has no keys of its own in the code                                                                                                         |
| AUTH-1       | Done     | One-time codes, tokens for 15 minutes, a refresh token that works once ([auth.md](auth.md))                                                                                             |
| AUTH-2       | Partly   | PIN or fingerprint, locked after 5 minutes, signed out after 5 wrong PINs. Open: a check on real phones                                                                                 |
| AUTH-3       | Done     | The server asks for the PIN again before sensitive actions                                                                                                                              |
| NETWORK-1    | **Open** | Needs the HTTPS addresses of the API (task 14.4)                                                                                                                                        |
| NETWORK-2    | **Open** | Certificate pinning needs these addresses, their certificates and a build of our own                                                                                                    |
| PLATFORM-1   | Partly   | Links only open screens, and the server checks every ID. Open: verified links (task 15.6)                                                                                               |
| PLATFORM-2   | Done     | The app has no web views                                                                                                                                                                |
| PLATFORM-3   | Done     | No screenshots of records, medicines, orders and bills, the PIN is hidden, push messages as above                                                                                       |
| CODE-1       | Done     | The oldest Android and iOS that Expo supports                                                                                                                                           |
| CODE-2       | Done     | The server can ask for an update, or insist on it                                                                                                                                       |
| CODE-3       | Done     | `npm audit`, Dependabot, CodeQL and a list of forbidden packages in CI                                                                                                                  |
| CODE-4       | Done     | Zod checks every answer of the API and everything read from storage                                                                                                                     |
| RESILIENCE-1 | **Open** | Rooted phones (task 15.6)                                                                                                                                                               |
| RESILIENCE-2 | **Open** | Changed copies of the app (task 15.6)                                                                                                                                                   |
| RESILIENCE-3 | **Open** | Making the code hard to read: to be decided with the auditor                                                                                                                            |
| RESILIENCE-4 | **Open** | Analysis while the app runs (task 15.6)                                                                                                                                                 |
| PRIVACY-1    | Done     | Asks only for camera, photos, notifications and exact times, each when it is needed                                                                                                     |
| PRIVACY-2    | Done     | No advertising or tracking. Crash reports do not say who the patient is                                                                                                                 |
| PRIVACY-3    | Partly   | Consent with its version. Open: the app's own privacy policy (task 16.4)                                                                                                                |
| PRIVACY-4    | Done     | Download of the data, withdrawing a consent, deleting the account                                                                                                                       |
