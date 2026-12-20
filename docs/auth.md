# Accounts and signing in

How a patient registers, signs in, stays signed in, changes their account and closes it. The requirements are in the `patient-accounts` and `security-privacy` specs.

There are no passwords. A patient proves that a mobile number is theirs by entering a 6-digit code sent to it by SMS. Only Indian (+91) numbers can have an account, and account holders must be 18 or older.

## Registering and signing in

Both start the same way, because the app does not know yet whether the number has an account.

```mermaid
sequenceDiagram
  participant App
  participant API
  App->>API: POST /v1/auth/otp/request (mobile)
  API-->>App: SMS with a 6-digit code
  App->>API: POST /v1/auth/otp/verify (mobile, code)
  API-->>App: verification token
  App->>API: POST /v1/auth/sign-in (verification token, device)
  alt The number has an account
    API-->>App: access and refresh tokens
  else ACCOUNT_NOT_FOUND
    App->>App: asks for details and consent
    App->>API: POST /v1/auth/register (verification token, details, accepted versions)
    API-->>App: access and refresh tokens
  end
  App->>App: the patient chooses a PIN
```

- **Codes** work for 5 minutes. After 5 wrong codes the number is locked for 15 minutes, even if a new code is sent. The SMS says that hospital staff never ask for the code, and the phone's keyboard offers to fill it in.
- **Limits on sending codes**, each for an hour and for all purposes together. Beyond them the answer is `OTP_LIMIT_REACHED`, with the time to wait.

  | For one         | Limit                | Why this many                                                                                    |
  | --------------- | -------------------- | ------------------------------------------------------------------------------------------------ |
  | Mobile number   | 5 codes              | Set by the spec. A parent gets one code per child, so adding more than 4 right away has to wait. |
  | Device          | 10 different numbers | Enough for a whole family. Anyone can make up a device ID, so this stops only simple abuse.      |
  | Network address | 50 different numbers | Mobile networks and hospital Wi-Fi put many patients behind one address.                         |

  Reaching one of the last two blocks the device or address for an hour, and is recorded as `otp.bulk_requests_blocked` in the audit log and as a "Security:" line in the server log. A code that could not be sent does not count. **Set `TRUSTED_PROXIES`** to the number of our own proxies before the backend, or the limit per address does nothing.

- **The verification token** works once, within 15 minutes. If signing in or registering fails, it can be used again, so the patient needs no second SMS.
- **Registering** records the accepted versions of the terms and the privacy policy. They are set by `POLICY_VERSIONS` in `backend/src/auth/account.service.ts`.
- **Hospital records** are matched by mobile number and date of birth. One match is linked, and the app shows it to the patient. No match creates a new patient at the branch they chose, or at the main branch. Anything unclear stops with `RECORD_NEEDS_REVIEW`, because linking the wrong record would show someone else's data.

## Staying signed in

| Token         | Lasts                         | Notes                                                                     |
| ------------- | ----------------------------- | ------------------------------------------------------------------------- |
| Access token  | 15 minutes                    | Sent with every request. The session behind it is checked every time.     |
| Refresh token | 30 days from its last renewal | Works once: each use returns a new one. Only its hash is in the database. |

Every route needs a session unless it is marked `@Public()`.

When the API answers 401, the app exchanges the refresh token and repeats the request once. Requests that fail together share one exchange. A refresh token that is used twice may have been stolen, so **every** session of the account ends. A lost connection never signs anyone out.

On the phone the tokens are kept in the encrypted storage of the operating system. Patient data is only kept in memory. All of it is cleared when the session ends.

**Signed-in devices.** `GET /v1/account/devices` lists them, and `DELETE /v1/account/devices/:id` signs one out at once and stops its push messages. The patient gets an SMS, a push and an inbox entry when the account is used on a device for the first time, and when a stolen refresh token ended every session. A failed SMS is sent again. A reinstalled app counts as a new device. The location of a device is empty until a service that finds places by network address is chosen: `sessions.location` is ready for it.

## The app lock

Every new session starts with choosing a 4-digit PIN. Fingerprint or face unlock is optional, and the PIN keeps working beside it.

- The app locks at every fresh start, and after more than 5 minutes in the background.
- Five wrong PINs sign the patient out. Restarting the app gives no extra tries.
- The phone checks the PIN to open the app, so that works without a connection. The API checks it too, before sensitive actions.

**Confirming again.** Having the phone open in your hand is not enough for a sensitive action. The API refuses it with 403 `STEP_UP_REQUIRED` unless the patient entered the PIN or used the fingerprint in the last 5 minutes.

1. When the patient chooses a PIN, `POST /v1/auth/step-up/setup` sends it with a random key, which stays in the encrypted storage of the phone. The API accepts this only within 15 minutes of signing in, and keeps only hashes of both, on the session.
2. `POST /v1/auth/step-up` takes the PIN, or the key after a fingerprint, and returns a pass that works for 5 minutes and only in this session. Five wrong PINs in a row end the session.
3. The app sends the pass as `X-Step-Up`. When the API answers `STEP_UP_REQUIRED`, `mobile/src/lib/api.ts` shows `StepUpScreen` and repeats the request once, so a screen needs no code for it.

Mark a route that needs this `@StepUp()`. These do: changing the mobile number, deleting the account, downloading the data export, withdrawing a consent, adding or removing a family member, and ending someone's access. Reports marked as sensitive need it too (`reports.service.ts`). `step-up.int-spec.ts` tries each of them without a pass.

Sessions from before this was built have no PIN on the server. The app then says so and offers to sign in again.

## Account changes

| Action                | Route                                                        | Notes                                                                                                                           |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| See or edit a profile | `GET` and `PATCH /v1/profile`                                | The app sends only what changed. Name, date of birth and gender belong to the hospital record and cannot be changed in the app. |
| Change mobile number  | `POST /v1/account/mobile/request-code`, `/v1/account/mobile` | The code goes to the **new** number. Other sessions stay signed in.                                                             |
| Sign out              | `POST /v1/auth/sign-out`                                     | Ends this session at once. Without a connection, the phone still forgets it.                                                    |
| Delete the account    | `GET`, then `POST /v1/account/deletion`                      | See below.                                                                                                                      |

**Deleting an account.** The app first lists the upcoming appointments, open pharmacy orders and family members that are affected. It cannot be confirmed before that list has loaded. Confirming closes the account, signs out every phone and unlinks every family member at once. Hospital records are kept.

What follows runs as background jobs in `backend/src/profile/`:

1. **Cancel and refund, right away.** Upcoming appointments and open pharmacy orders are cancelled, for the patient and for family members that no other account manages. Whatever was paid is refunded in full, except for appointments less than 2 hours after the request. A video consultation that the doctor missed is always refunded. An order that is already packed goes ahead. The patient gets an SMS about the refund.
2. **Erase, after 30 days.** The profile, medicines, dose logs, insurance policies with their card images, pharmacy orders, uploaded prescriptions, the times of video consultations, consents, sessions, push tokens and notifications are deleted. Payments, refunds and the audit log stay, as the law requires. They keep the account's random ID, which no longer leads to a person. A family member's profile stays while another account manages it, and the patient's own profile stays if they registered again.

Every step can be repeated. If the hospital system or the payment gateway is down, the job tries again, and an hourly sweep restarts whatever is still open. Two error messages in the log need a person:

| Log message                                        | What to do                                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `Refund refused: staff must handle it`             | The gateway will not refund this payment. Refund it by hand. The patient was told to expect contact. |
| `Erasure is overdue: bookings are not settled yet` | Cancelling or refunding has failed for 30 days. Nothing is erased until it succeeds.                 |

## Family members

An account can have up to 6 family members besides the patient. The code is in `backend/src/family/`.

**Whose data a request is about.** Every route about one person's data needs an `X-Profile-Id` header. Mark such a route `@ProfileScoped()` and read the ID with `@CurrentProfile()`. The guard checks on each request that the account is linked to that profile right now. Anything else gets the same 403 `PROFILE_NOT_LINKED`, whether or not the profile exists, and is recorded in the audit log. Without the header the answer is 400: the API never guesses the person.

**Records of someone else.** Look a record up together with the profile or account it has to belong to, and answer 404 with the same body when it is not there and when it is not theirs. `DeniedAccessInterceptor` then logs every such answer by itself, as `record.access_denied` in the audit log and as a "Security:" line in the server log. `record-access.int-spec.ts` asks for another patient's records on every route that has an ID, and fails for a new route until it is in its list.

**Adding someone.** Knowing a person's name, birth date and number must not be enough to see their records. So a hospital record is only searched for by the account holder's own number, and by a number whose owner has entered a code:

| Who is added                   | Who enters a code                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| An adult with their own number | That person                                                                                                               |
| An adult without a number      | The account holder                                                                                                        |
| A child                        | The account holder, as parent or guardian. If the hospital has the child under another number, its owner too, afterwards. |

1. `POST /v1/family/requests` takes the details and says who has to approve first. They are kept for 10 minutes.
2. `POST /v1/family/requests/:id/send-code` sends the code, and `POST /v1/family/requests/:id/approve` takes it. The answer names the next person to approve, or holds the new family member.
3. If the hospital system fails after the last code, `approve` can be repeated without a code.

A record is linked if its name fits too, so that twins are not mixed up. If nothing is found, the hospital gets a new patient. If it is unclear, the answer is `RECORD_NEEDS_REVIEW`. If the person turns out to have another number of their own, it is `MEMBER_HAS_MOBILE`.

**Removing someone.** `DELETE /v1/family/:profileId` ends the access at once and withdraws the consent behind it. Withdrawing that consent with `POST /v1/account/consents/:id/withdraw` does the same. Other accounts linked to the person keep their access, and the hospital record stays.

**Shared members.** Several accounts can be linked to the same person, such as a child of two parents. They see the same data, and each link ends on its own. When a second account is linked, the first one gets a notification, and `GET /v1/family` then says `isShared` for both.

**Who can see my data.** `GET /v1/family/access` lists the accounts that are linked to the patient's own profile. `DELETE /v1/family/access/:id` ends one of them at once, and that account gets a notification.

**Turning 18.** A guardian's consent does not count for an adult, so someone who was added as a child has to agree themselves. An hourly job (`adulthood.processor.ts`) does this:

1. It tells the account holder that the member is 18.
2. If the app knows the member's own number, the access ends 90 days after the birthday. If the number became known later than that, there are at least 30 days to agree. Without a number the access stays, because nobody can be asked.
3. After the deadline it ends the access, tells the account holder and invites the member by SMS to register.

To agree, the member reads a code to the account holder. `POST /v1/family/:profileId/adult-consent/send-code` sends it, with the member's number in `mobile` if the app does not know it yet, and `POST /v1/family/:profileId/adult-consent` takes it. The number counts as the member's own only after that. Until then it is kept on the link (`memberMobile`), and it is used for two things: the member finds their own record when they register with it, and they cannot be added again without it. Every account needs the member's consent separately.

`adultConsent` in `GET /v1/family` is set while someone still has to agree. It holds the deadline and the number.

**In the app.** The header of every tab shows whose data is open and leads to the list to switch. While it is a family member, a banner names them on every tab and on the screen to edit their details. The screens about the account itself, such as privacy and changing the number, are always about the patient, so they have no banner. The app opens with the patient's own profile each time.

Load data about one person with `useActiveProfileQuery` (`mobile/src/features/profile/profileQuery.ts`). It sends the active profile and makes it part of the cache key, so switching loads new data and never shows someone else's. Put `<ProfileBanner />` on every new screen about one person. If the server answers `PROFILE_NOT_LINKED`, the app goes back to the patient's own profile and says why.

The family list marks shared members, and leads to asking a member who turned 18 for their consent (`adult-consent.tsx`). "Who can see my data" (`data-access.tsx`) opens from the privacy screen.

## Consents and the data export

The routes are under `/v1/account`, and the code is in `backend/src/privacy/`.

**Consents.** `GET consents` lists every consent the patient has given, with its version and dates. Giving a consent adds a row. Withdrawing it sets a date on that row, so the history stays. `PUT consents/promotions` gives or withdraws the consent to health tips and offers. The terms and the privacy policy are required, so withdrawing one of them means deleting the account: the app explains this and opens the deletion screen. A deletion withdraws every consent.

**Data export.** A patient can ask for a copy of their data:

1. `POST export` records the request. There is one copy at a time: while it is being prepared or can be downloaded, asking again returns the same one.
2. A background job builds a ZIP with a page to read (`your-data.html`) and the same data as JSON. It covers the patient and their dependants, who are family members under 18 or without a mobile number of their own. Other adults can ask for their own copy.
3. The patient gets an inbox entry and a push notification. Neither mentions health data.
4. For every download, `POST export/:id/request-code` sends a code to the patient's number, and `POST export/:id/download` exchanges it for a link. The link works for 10 minutes, because anyone who has it can open the file.
5. After 7 days the copy can no longer be downloaded, and the hourly sweep deletes the file. The sweep also deletes the files of closed accounts, and restarts exports whose job was lost.

Files are kept through the `FileStorage` port. Its mock keeps them in memory, so a restart of the backend loses them, and the patient can then ask for a new copy. With `FILE_STORAGE_ADAPTER=s3` they are in a private S3 bucket.

The log message `Data export is overdue` needs a person: the patient was promised a copy within 72 hours, and preparing it keeps failing. The failed job's own error says why.

## Trying it locally

With `OTP_MOCK_PRINT=true`, the backend prints each code instead of sending an SMS. The [README](../README.md) explains how to start everything.

| What                                  | Where                                                                                                                   |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| API: codes, accounts, sessions        | `backend/src/auth/`                                                                                                     |
| API: profile, mobile number, deletion | `backend/src/profile/`                                                                                                  |
| API: family members                   | `backend/src/family/`, `backend/src/auth/profile-access.guard.ts`                                                       |
| API: consents, data export            | `backend/src/privacy/`                                                                                                  |
| App: screens                          | `mobile/src/app/(auth)/`, `mobile/src/app/(tabs)/profile.tsx`                                                           |
| App: family members                   | `mobile/src/app/{family,add-family-member,switch-profile,adult-consent,data-access}.tsx`, `mobile/src/features/family/` |
| App: consents, data export            | `mobile/src/app/privacy.tsx`, `mobile/src/app/download-data.tsx`                                                        |
| App: session and token renewal        | `mobile/src/store/session.ts`, `mobile/src/lib/api.ts`                                                                  |
| App: lock, confirming again           | `mobile/src/features/lock/`, `mobile/src/lib/stepUp.ts`                                                                 |
| Response formats shared by both       | `auth.ts`, `profile.ts`, `privacy.ts` and `family.ts` in `packages/contracts/src/`                                      |
