# Security and data protection

What the people who run the system need to know. How patients sign in, and when the app asks for the PIN again, is in [auth.md](auth.md). How uploads are checked is in [his-integration.md](his-integration.md#uploaded-files).

## The audit log

Views, downloads, changes and refused requests are written to the `audit_log` table. The database refuses to change or delete its rows.

Every minute a job copies new rows to write-once storage (`backend/src/audit-archive/`), so that even someone with full access to the database cannot hide anything. The files are in `audit/<year>/<month>/<day>/`, with one JSON object per line. `audit_archive_batches` lists them with the rows in each. A row is copied after 5 minutes. If a copy fails, the next run goes on with the same rows.

**Before going live:**

- Create a bucket in Mumbai with **Object Lock**, which can only be turned on for a new bucket with versioning. Set `AUDIT_ARCHIVE_ADAPTER=s3` and `AUDIT_ARCHIVE_BUCKET`. The default mock keeps the files in memory only. Each file is locked for 3 years in compliance mode: nobody can delete it earlier, **not even AWS support or the owner of the account**. So use another bucket for tests.
- The role of the backend needs `s3:PutObject` and `s3:PutObjectRetention` on it, and nothing else.
- Reading it needs a role of its own, for named security and compliance staff, with CloudTrail data events on the bucket to record each access (task 14.1).

A "Job failed" line of the queue `audit-archive` in the server log needs a person if it goes on for an hour.

## How long data is kept

A job deletes old data at 2:30 every night and logs how much it was. The periods are in `RETENTION_DAYS` in `backend/src/retention/retention.service.ts`.

| Data                                      | Kept for                                      | Deleted by                       |
| ----------------------------------------- | --------------------------------------------- | -------------------------------- |
| One-time codes, and what limits them      | At most an hour                               | Redis                            |
| Notification inbox                        | 90 days                                       | The nightly job                  |
| Problem reports                           | 1 year                                        | The nightly job                  |
| Signed-in devices                         | 1 year after they were signed out, or ran out | The nightly job                  |
| A person whom no account is linked to     | 30 days after the last link ended             | The nightly job                  |
| Files of a data export                    | 7 days                                        | The hourly sweep                 |
| Uploaded prescriptions that no order used | 1 day                                         | The pharmacy sweep               |
| App data of a deleted account             | 30 days                                       | The deletion job                 |
| Uploads with malware                      | 30 days                                       | A rule on the bucket (task 14.1) |
| Payments, refunds and the audit log       | As the law requires, without names            | Nobody yet                       |

A person is not erased while a medicine order is on its way or a payment is open. Hospital records are never deleted: they belong to the hospital system.

## Changing the key for tokens

The app gets two kinds of short-lived tokens, signed with `JWT_SECRET`. Each one names its key, so the key can be changed without signing anyone out. Do this once a year. Wait until every server runs the new settings before the next step.

1. Make a new secret: `openssl rand -base64 48`.
2. Put it into `JWT_OTHER_SECRETS` and deploy. Every server now accepts it.
3. Swap the two: the new one in `JWT_SECRET`, the old one in `JWT_OTHER_SECRETS`. Deploy. New tokens use the new key.
4. After 15 minutes, when the last old token has expired, empty `JWT_OTHER_SECRETS` and deploy.

If the key was **stolen**, put a new one into `JWT_SECRET` at once and keep nothing in `JWT_OTHER_SECRETS`. The app notices that its tokens no longer work and gets new ones by itself. A test goes through these steps (`token.service.spec.ts`).

## Alerts

These lines in the server log begin with "Security:" and are in the audit log too, except the one about webhooks. Alarms on them come with the cloud setup (tasks 14.1 and 15.10). **Until then nobody is told.** What to do is in [incident-response.md](incident-response.md).

| In the audit log              | Meaning                                                        | Alarm when             |
| ----------------------------- | -------------------------------------------------------------- | ---------------------- |
| `record.bulk_access`          | One account opened over 100 different records within an hour   | Every time             |
| `session.token_reused`        | A sign-in was used twice, so it may have been stolen           | Every time             |
| `upload.malware_found`        | An upload had malware in it                                    | Every time             |
| `otp.bulk_requests_blocked`   | A device or address asked for codes for many numbers           | Every time             |
| `record.access_denied`        | Someone asked for a record that is not theirs, or is not there | Over 20 within an hour |
| `profile.access_denied`       | Someone asked for a person whom their account is not linked to | Over 20 within an hour |
| `session.too_many_wrong_pins` | Five wrong PINs (no "Security:" line)                          | Over 20 within an hour |
| None                          | A payment webhook had a wrong signature                        | Over 5 within an hour  |
