# Hospital system integration

**Status:** the interfaces of the hospital information system (HIS) are not known yet. Until they are, the backend runs on mock data. This page explains how the mocks work, how to switch to a real service, and what we need from the hospital's IT team. It will hold the findings of OpenSpec task 2.5.

## Working with mock data

The backend never talks to an outside system directly. Each one sits behind a port, and a setting chooses which adapter answers it. Every port uses its mock unless told otherwise, so local and dev environments need no setup.

| Port             | Setting                   | Covers                                                         |
| ---------------- | ------------------------- | -------------------------------------------------------------- |
| `HisPatientPort` | `HIS_PATIENT_ADAPTER`     | Finding, reading and registering patients                      |
| `SchedulingPort` | `SCHEDULING_ADAPTER`      | Branches, doctors, slots, holds and appointments               |
| `RecordsPort`    | `RECORDS_ADAPTER`         | Lab reports, prescriptions and visits                          |
| `BillingPort`    | `BILLING_ADAPTER`         | Bills, advance deposits, payments and receipts                 |
| `PharmacyPort`   | `PHARMACY_ADAPTER`        | Medicine catalog, stock and orders                             |
| `InsurancePort`  | `INSURANCE_ADAPTER`       | Insurers, policy checks and claims                             |
| `PaymentGateway` | `PAYMENT_GATEWAY_ADAPTER` | Payment orders, webhooks and refunds                           |
| `VideoProvider`  | `VIDEO_ADAPTER`           | Video rooms and join tokens                                    |
| `OtpSender`      | `OTP_ADAPTER`             | OTP text messages                                              |
| `SmsSender`      | `SMS_ADAPTER`             | Service messages by SMS, such as refund updates                |
| `PushSender`     | `PUSH_ADAPTER`            | Push notifications                                             |
| `FileStorage`    | `FILE_STORAGE_ADAPTER`    | Private files with short-lived download links: `s3`, or a mock |
| `AuditArchive`   | `AUDIT_ARCHIVE_ADAPTER`   | The write-once copy of the audit log: `s3`, or a mock          |
| `MalwareScanner` | `MALWARE_SCANNER_ADAPTER` | Scanning uploads: `clamav`, or a mock                          |

The mock data is in `backend/src/integrations/mock/fixtures/`. It is made up, and its dates move with today's date. Changes made while the backend runs, such as a booking, are kept in memory and reset when it restarts.

## Switching on a real service

Ports can be switched one at a time, for example real scheduling with mock billing.

1. Write the adapter, for example `backend/src/integrations/fhir/fhir-scheduling.adapter.ts`. It implements the port and turns every failure into a `PortError`.
2. Add it to `PORT_REGISTRY` in `backend/src/integrations/adapter-registry.ts`, for example `{ mock: MockSchedulingAdapter, fhir: FhirSchedulingAdapter }`.
3. Run the port's contract tests from `backend/src/integrations/contracts/` against the hospital's **test** system. The mock passes the same tests, so the rest of the backend should not notice the change.
4. Set `SCHEDULING_ADAPTER=fhir` in that environment. Calls are traced and timed automatically.

A name that is not in the registry stops the backend at startup, so a typo cannot silently bring back mock data.

## Questions for the hospital's IT team

1. Which HIS product and version is used, and is it the same at every branch?
2. Which interfaces does it offer: HL7 FHIR, a vendor REST API, database views, or something else? Is there documentation?
3. Is there a test system with made-up patients that we can use?
4. How do we connect? We expect a site-to-site VPN from AWS Mumbai. Who sets it up, and how long does it take?
5. How does our backend sign in, and are there limits on how many calls it can make?
6. Does one patient ID (MRN) cover all branches?
7. Can slots be held for a few minutes while a patient pays, and can bookings be made, moved and cancelled from outside? If the answer to a booking gets lost on the way, can we safely ask again and get the same booking?
8. Does the HIS record that a doctor has released a report to the patient?
9. Can it notify us when a report, bill or claim changes, or must we check regularly?
10. Are pharmacy stock, orders, insurance and claims in the HIS, or in separate systems?
11. The hospital's website already takes bookings, including video consultations. Its pages mention a Frappe system that supplies the branch list. Does that system also hold doctors, slots and bookings, is it connected to the HIS, and can our backend use its API?
12. When a patient changes their mobile number in the app, can we update it in the HIS? Otherwise the hospital keeps the old number, and a patient who registers again with the new one would not be matched to their record.
13. For each doctor, can we get the gender, years of experience, languages, a photo (as an https address), and a fee for each branch and consultation type? Search, filters and the doctor profile need them.
14. For each branch, can we get the departments and the exact map location (latitude and longitude)? Until we have the location, directions can only use the address.
15. Can we ask for the next free slot of many doctors in one call? Without it, every doctor search needs one call per doctor.
16. When a patient checks in at a branch, does the HIS record it straight away, and does it give a queue number? Does the branch record patients who did not come, and can our backend mark a missed video consultation?
17. Can we ask for all appointments that were booked or changed since a given time? Does the HIS record whether the hospital or the patient made the change, when, and a coded reason?
18. Can our backend record an online payment against a bill, with the gateway's payment ID as the key? If the answer gets lost on the way, can we safely send the same payment again? Does the HIS refuse a payment that is more than what is due?
19. Does the HIS make a PDF receipt for such a payment?
20. How should a consultation fee that was paid online be recorded? Today the backend only books the appointment, so the branch cannot see in the HIS that the fee is paid.
21. Can we get a list of the payments on a bill, including those made at the counter? Until then the app shows their total, and lists only the payments made in the app.
22. Can we ask for all open advance deposit requests in one call, or be told about new ones? Does the final bill list the deposits that it deducts, and what happens to a deposit that is larger than the final bill?
23. For each line of a bill, can we get the GST rate, the GST amount and the HSN or SAC code? May the bill number serve as the number of the GST tax invoice (at most 16 characters, without gaps within a financial year), or does the HIS issue its own invoices? The hospital's accountant has to approve the invoice layout.
24. Which report categories exist, and which of them must wait for the doctor? Are HIV tests, biopsies and cancer markers each in a category of their own? (See "Medical records".)
25. Does the HIS record when a report became final and when it was released? Can it list the reports of all patients that changed since a given time?
26. Are there PDF files of reports, prescriptions and signed discharge summaries? Are visit notes written for patients, or only for doctors? May a prescription be ordered again, and does the HIS record that for each medicine?
27. For each prescribed medicine, can we get the generic names, the times of the day as data rather than text, and an ID that stays the same when the prescription is changed?
28. Can the hospital's pharmacists give us a list of medicine families, so that a penicillin allergy also warns about amoxicillin?
29. How does the insurance desk take in a new policy with images of the card, and can it record the result, the coverage and the date of the last update where our backend can read them?
30. Which insurers and TPAs are empanelled at which branch, and who keeps that list up to date?
31. Can we ask for all claims and pre-authorizations that changed since a given time, with the insurer's question and the documents it wants? Can documents be attached to a claim from outside?
32. For each branch pharmacy, can we get the delivery fee, the order value from which delivery is free, the minimum order, the PIN codes it delivers to, and whether it can deliver medicines that need cooling? Who keeps them up to date?
33. Does the pharmacy system give each medicine an ID that the prescriptions use too? Does it record the generic name, the form and the strength as separate fields, so that we can check that a substitute is the same?
34. Can our backend send a paid order with our own ID, and safely send it again if the answer gets lost? Can we ask for all orders that changed since a given time?
35. Can the pharmacist reject single items of an order, offer a substitute and wait for the patient's answer? Does the pharmacy system refuse to cancel an order once it is packed, and does it make a pickup code?
36. Where can a doctor see the link that opens a video consultation, so that nobody else sees it? Can our backend replace the link when the appointment moves?
37. Can our backend add the notes and the e-prescription of a video consultation to the patient's record, and mark the appointment as completed? If the answer gets lost on the way, can we safely send the same ones again? What does a legally valid e-prescription need, such as the doctor's registration number and signature, and who adds it?
38. Can an appointment change from a video consultation to a visit in person and keep its ID? Can the HIS leave an appointment open that the doctor missed, until the patient has chosen another time or a refund?
39. Do doctors get video consultations from the hospital's website in another way today? A patient who uses the app can join those in the app too.

## Doctor search

The backend reads all doctors from `SchedulingPort` for each search, and does the searching and filtering itself, so the HIS does not need a search of its own. Nothing is stored. The branch, consultation type and fee filters must all fit the same fee: a doctor with a cheap video consultation does not show up under in-person visits at that price.

Symptoms and everyday words, such as "chest pain" or "sugar", are matched to specialties in `backend/src/doctors/doctor-terms.ts`. Two things have to happen before launch:

- **The hospital's doctors review the list.** We wrote it ourselves. It decides which specialty a patient sees first.
- **The specialty names are matched to the HIS.** A specialty that is spelt differently there is still found by name, but not by symptom.

The app has a second list, `mobile/src/features/doctors/emergencyTerms.ts`: searches such as "chest pain" or "stroke" also show the emergency call button. **The doctors have to review that list too.**

Both lists are in English only. Telugu and Hindi words find doctors, or show the button, only once they are added.

## Booking

`POST /v1/appointments` books for the profile in `X-Profile-Id`. The code is in `backend/src/appointments/`.

- **In-person, `payment: "at-branch"` (the default):** the slot is held and confirmed at once. The answer has the appointment and the fee due at the branch.
- **In-person with `payment: "now"`, and every video consultation:** the slot is held for 10 minutes. The answer is `awaiting-payment`, with the amount and the deadline. Once the payment has arrived, `HoldService.confirmPaid` books the slot and saves the appointment ID on the payment. If the slot is no longer held by then, the payment is refunded in full.
- **Too many appointments:** the answer is 409 `BOOKING_LIMIT_REACHED` (5 upcoming) or `DOCTOR_DAY_LIMIT_REACHED` (1 with the same doctor on the same day), with the appointments in the way. Slots held for a payment count too, and the second limit also applies to moves. Both numbers are settings: `MAX_UPCOMING_APPOINTMENTS` and `MAX_APPOINTMENTS_PER_DOCTOR_AND_DAY`.
- **Slot taken:** the answer is 409 `SLOT_TAKEN`, with up to five next free times of the same doctor, branch and consultation type.

The HIS alone decides who gets a slot. Our `appointment_holds` table only records which account started which booking. A job releases an unpaid slot when its time is up, and a sweep every 5 minutes catches any that were missed. Three things are therefore required of a real adapter: a second hold on a slot is refused, confirming a hold twice gives the same booking, and releasing a hold that became a booking does nothing. The contract tests check all three.

`GET /v1/appointments` reads the list from the HIS each time, so a check-in, the queue number and a no-show recorded by the branch show up without any copy on our side.

**No-show.** The branch records a missed visit in the HIS. For a video consultation the backend does it: a check is planned in `video_no_show_checks` for 30 minutes after the start, when patients can no longer join. If the patient has not joined by then, but the doctor has, a job marks the appointment in the HIS and tells every linked account. The fee is kept in both cases. See "Video consultations" for a doctor who does not join.

**Changes.** `POST /v1/appointments/:id/reschedule` and `.../cancel` work until 2 hours before the start. After that the answer is 409 `TOO_LATE_TO_CHANGE`, with the branch's phone number.

- A move keeps the doctor and the consultation type. A paid appointment cannot move to a branch with a different fee (`FEE_DIFFERS`).
- A cancellation refunds whatever was paid, in full. The refund is recorded before the HIS is asked to cancel, and a job sends it afterwards. If the HIS gives no answer, the job finds out later whether the appointment was cancelled, and sends or drops the refund.

**Reminders.** Every account linked to the patient is reminded 24 hours and 2 hours before the start, in the inbox and by push. The reminders to come are in `appointment_reminders`, and a job sends the due ones every minute. It first checks the appointment in the HIS, so nobody is reminded of one that was cancelled.

**Changes made by the hospital.** Every minute a job asks the HIS for the appointments that were booked or changed since the last time (`SchedulingPort.listChangedAppointments`, with 5 minutes of overlap). `sync_positions` keeps how far it got, and `hospital_changes` what patients have been told, so nothing is told twice or lost.

- Appointments booked at a branch, by phone or on the website get reminders too.
- If the hospital cancels an appointment, every linked account gets an inbox message, a push and an SMS, and whatever was paid is refunded in full. `GET /v1/appointments/:id/alternatives` suggests other times with the same doctor and with other doctors of the specialty.
- If the hospital moves one, the patient is asked to accept the new time (`POST /v1/appointments/:id/accept`). Until then they can cancel it with a full refund, also within the 2 hours before the start.

The adapter must say who made a change: `hospitalChange` is only for changes by the hospital, with a coded reason, never free text, which could hold health information. The two SMS texts have to be registered with the operator before launch.

## Video consultations

The code is in `backend/src/video/`. Each video appointment has a row in `video_visits`, and gets a new one when it moves. The appointment, the notes and the prescription are only in the HIS.

| Minutes from the start | What happens                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------- |
| -10                    | The patient and the doctor can join. The first of them creates the room.              |
| +15                    | A doctor who is not in the room has missed the consultation.                          |
| +30                    | Nobody can join any more. A patient who was not there is marked as no-show.           |
| +90                    | The room ends by itself, and the appointment is completed.                            |
| +24 hours              | The link of the doctor stops working, so the notes have to be written down before it. |

**Who was there** is asked from the video provider every minute (`VideoProvider.getAttendance`). Having asked for a token does not count.

**Consent.** `POST /v1/video-visits/:id/consent` saves the version of the text, the time, the account and its relationship to the patient in `consents`. Every account that joins needs its own, for each consultation. A new text gets a new `TELEMEDICINE_CONSENT_VERSION`. Someone who does not agree can still change to a visit in person (`POST /v1/appointments/:id/in-person`), also within the 2 hours before the start. That visit is paid at the branch, and the video fee is refunded in full.

**A doctor who does not join.** The linked accounts are told, and choose: another time without a new payment, a visit in person, or a full refund. The appointment stays `booked` in the HIS until then. There is no deadline.

**The doctor** has no account. A job sends the HIS a link for each video consultation (`SchedulingPort.saveDoctorLink`): `<DOCTOR_VISIT_URL>#<visit>.<key>`. Whoever has the link is the doctor, so only the assigned doctor may see it. We store a hash of the key only. The backend serves the page behind the link at `/doctor-visit` (`backend/src/video/doctor-page/`), so `DOCTOR_VISIT_URL` is the address of the API followed by that. With the key in the `X-Doctor-Key` header the page shows who the patient is, opens the call in a new tab, confirms the identity and saves the notes with the e-prescription. Notes that were not saved are lost when the page is closed, after a warning: nothing is kept on the doctor's computer except the link, until the tab is closed. Other web pages cannot show this one inside themselves, so the HIS has to open it in a tab or window. Without a confirmed identity an e-prescription is refused, also by a rule in the database.

**Trying it locally.** With `DOCTOR_LINK_MOCK_PRINT=true` the backend prints the link for the doctor. The mock video provider has no call: whoever gets a token counts as being in the room.

What a real adapter has to do:

- **`createRoom`** must turn recording off and say in `isRecorded` what the provider has really set. If that is true, nobody gets a token. The same `consultationId` must give the same room.
- **`createJoinToken`** must make a token for this one room that nobody can enter with after `expiresAt`. It must not end a call that is going on.
- **`getAttendance`** must still answer after the room has ended.
- **`saveDoctorLink`** replaces the earlier link of the same appointment.
- **`saveConsultation`** and **`completeAppointment`** must do nothing when they are sent again. The notes are a text for the patient.

## Payments

Bills stay in the HIS and are read each time. The payments made in the app are in our `payment_attempts` table, one row per try, and the refunds in `refunds`. The code is in `backend/src/payments/`.

1. `POST /v1/payments` with `purpose` (`BILL`, `DEPOSIT`, `APPOINTMENT` or `PHARMACY_ORDER`) and `targetId` (the bill, the deposit, the hold of a booking, or the pharmacy order) creates an order at the gateway. For a bill or deposit the app also sends `amountPaise`, which is checked against what the HIS says is due. The price of an appointment or a pharmacy order always comes from the server. A database rule allows one attempt in progress for the same thing.
2. The app opens the gateway's checkout with that order.
3. The gateway sends a webhook to `POST /v1/payments/webhook`. If its signature is right, a job asks the gateway which payments the order has. Nothing in the webhook itself is believed, so a repeated or unknown one is harmless. The same question is asked when the app reads the payment, and every minute for payments that no webhook has settled.
4. Once the gateway says that the money was taken, the payment is `PAID`. A job then records it in the HIS, books the held slot, or places the pharmacy order, and saves the `outcome`. While the HIS is down the job is repeated, and a sweep every minute starts it again if Redis has lost it.

An attempt that nobody begins to pay ends after `PAYMENT_TIMEOUT_MINUTES` (30), or when the held slot is released. One that the bank is still working on never ends by itself.

**Money we cannot use is refunded in full**, and the patient is told: the HIS refuses the payment, for example because the bill was paid at the counter; the slot was released, or the appointment cancelled, before the payment arrived; the same order or slot was paid twice; or the amount is not the one we asked for. A payment that had failed and is confirmed late still counts as paid. An hourly job looks for those for 3 days, and asks the gateway how the refunds are getting on.

A refund that the gateway refuses is logged as an error, and the patient is asked to contact the branch. **Billing staff have to handle it.**

**Part payments.** A bill or deposit can be paid in parts of at least `MIN_PART_PAYMENT_RUPEES` (100). When less than that is due, all of it has to be paid.

**Advance deposits.** Every 5 minutes a job reads the open requests of all patients and tells the linked accounts about new ones, without saying that the patient is in hospital. Which ones they have heard of is in `deposit_notices`. The final bill deducts the deposits paid. From then on a deposit takes no more payments, and one that arrives later is refunded.

**Receipts.** Those for bills and deposits come from the HIS. For a consultation fee or a pharmacy order the backend makes the PDF itself. For a bill with taxable items it makes a GST tax invoice instead, from the lines of the bill, with the bill number as the invoice number. Each payment for such a bill gives the same invoice with that payment on it. The tax is split into CGST and SGST, as every branch is in Telangana. The PDFs can only show Latin letters: others in a name become question marks.

**Claim documents.** For a visit that is over, fully paid and not covered by an insurer, `GET /v1/visits/:visitId/claim-documents` makes one PDF of the bills, receipts, discharge summary, reports and prescriptions, with a contents page. The HIS links only an inpatient bill to its visit (`admissionId` is the `visitId`). The rest is matched by branch and by the days of the visit, so a test done a week later is not in it. **The hospital has to confirm this rule**, or tell us how the HIS links a bill, report and prescription to a visit. Sensitive reports are never included. A document that the HIS does not have yet is listed as "not ready". One that cannot be read, such as a PDF with a password, stops the download with `DOCUMENT_NOT_READY`.

What a real adapter has to do:

- **`BillingPort.postPayment`** must give the first receipt when the same payment is posted again. It may only answer `REJECTED`, `CONFLICT` or `NOT_FOUND` when the payment was certainly not recorded, because the patient then gets the money back. If there is any doubt, the answer is `UNAVAILABLE`.
- **`BillingPort`** must refuse a payment for more than what is due, also for a deposit, and any payment for a deposit whose final bill has been issued. A `Bill` must add up: the total less the insurance, the deposits and the payments is the balance.
- **`BillingPort.listReceipts`** is for the claim documents below, and has to include what was paid at the branch.
- **`PaymentGateway`** must take the money at once when the bank allows it (automatic capture), and must give the same order or refund when asked again with the same key. Razorpay orders have no such key, so the adapter has to look for an order with the same `receipt` first.
- **`listOrderPayments`** must report a payment that the patient walked away from as `failed` in the end. As long as it says `created` or `authorized`, the bill cannot be paid again.
- The checkout in the app must not retry by itself after a failure. The app asks for a new payment instead.

With the mock gateway, `POST /v1/mock-checkout/:gatewayOrderId` with `{"result": "captured"}` stands in for the checkout. The result can also be `failed`, or `created` for a payment that is still on its way.

## Medical records

`GET /v1/reports`, `/v1/prescriptions` and `/v1/visits` list the records of the profile in `X-Profile-Id`, and the same paths with an ID open one. The documents are at `/v1/reports/:id/pdf`, `/v1/prescriptions/:id/pdf` and `/v1/visits/:id/discharge-summary`. The code is in `backend/src/records/`. Everything is read from `RecordsPort` each time and nothing is kept. Every list, view and download is in the audit log, and if that entry cannot be written, the record is not shown.

**Sensitive reports.** `SENSITIVE_REPORT_CATEGORIES` lists the categories that wait for the doctor. Left empty, it is HIV tests, histopathology, cytology and tumour markers. A report without a category is held back too. One class, `ReportReleasePolicy`, decides for the lists, the documents and the notifications:

| `releasedToPatient` | What the patient sees                                              | Notification |
| ------------------- | ------------------------------------------------------------------ | ------------ |
| `true`              | The report, like any other                                         | On release   |
| `false`             | "Awaiting doctor review", with the name of the test and the date   | None yet     |
| `null`              | "Collect from your doctor", with the name of the test and the date | Never        |

The release flag is ignored for all other categories: those reports are shown as soon as they are ready.

**"New report" messages.** Every minute a job asks for the reports that changed since the last time, and tells each linked account about those that became final or were released. The message has the person's name and the test, and for a sensitive report only the person's name. `sync_positions` holds how far the job got, with 10 minutes of overlap, and `report_announcements` holds which reports were announced. A report is announced once, so a later correction is not news. Nobody is told about a report that was ready before they were linked to the person.

A real adapter must therefore:

- **Give each report a precise category.** If HIV tests are filed under "serology", they cannot be told apart from harmless ones.
- **Keep `reportedAt` at the moment the report became final,** also after a correction.
- **List changed reports of all patients by time** (`listReportChanges`), including a release, at most 10 minutes after they happen.
- **Give the out-of-range flags.** The app shows the lab's flags and does not compare values with ranges itself.
- **Put only text meant for the patient in a visit's `summary`,** and report a discharge summary only once it is signed. Neither the app nor the backend can tell whether such a text mentions a result that is still held back.

## Medicines

`/v1/medications` is the list of medicines that a person takes, with the doses they logged. The code is in `backend/src/medications/`. Unlike the records, this list belongs to the app: nothing is sent to the HIS, and the hospital's doctors do not see it.

**From a prescription.** `POST /v1/medications/from-prescription` copies each medicine with its dose, frequency and duration. The course starts on the day the prescription was issued, also when the patient adds it later, and medicines whose course is over are left out. The reminder times come from `timing`: morning 8:00, afternoon 13:00, evening 18:00 and night 21:00. Without `timing` there are no reminders until the patient chooses times: the backend does not guess what a text such as "1-0-1" means.

**Allergies.** Before a medicine is saved, its name and ingredients are compared with the allergies on the profile. A match gives 409 `ALLERGY_MATCH`, and the medicine is only saved with `confirmAllergyMatch: true`. For a medicine that the patient typed in, the ingredients come from the pharmacy's catalog (`PharmacyPort.searchCatalog`). If the catalog does not answer, the medicine is not saved. **The check compares names only.** A patient with a penicillin allergy is not warned about amoxicillin. Warning about families of medicines needs a list from the hospital's pharmacists.

**Doses.** `POST /v1/medications/doses` takes what phones logged while they were offline. There is one log for each dose. If two phones disagree, taken wins over skipped, and skipped over missed, whichever came first: believing that a dose was not taken when it was can lead to a second one. It also means that "taken" cannot be changed back.

**Reminders.** The phone sets them itself, up to 60 days ahead, so they work without a network. They are set again whenever the app is opened and whenever the list changes. iPhones keep at most 64 reminders of an app; when there are more, the last one asks the patient to open the app. Answers wait on the phone until they can be sent. A reminder that nobody answers for 4 hours is logged as missed. The code is in `mobile/src/features/medicines/`.

Android 14 and later show reminders up to an hour late unless the patient allows "Alarms & reminders" for the app. The app says so and opens that setting.

A real adapter must therefore give each medicine of a prescription an ID that never changes, its ingredients by generic name, and structured times of the day.

## Insurance

`/v1/insurance` has the insurers, the policies of the profile in `X-Profile-Id`, and its claims and pre-authorizations. The code is in `backend/src/insurance/`. The policies belong to the app. What the insurance desk finds out about them, and the claims, are read from `InsurancePort` each time and not kept.

**Policy numbers** are encrypted in the database with AES-256-GCM and the key in `POLICY_NUMBER_KEY` (32 bytes in base64, a different one for each environment). Without the key they cannot be read again, so it belongs in the secrets store with its own backup. The app only ever gets the last 4 characters. The full number goes to the insurance desk and nowhere else.

**Verification.** Every minute a job sends new and changed policies, with both sides of the card, to the desk (`submitPolicy`). Until then, and until the desk has decided, a policy is pending. A change by the patient always starts this again.

**No cashless treatment.** An insurer with an empty `cashlessBranchIds` is not empanelled. Its policies are saved and verified like others, because the patient can still claim the money back, and the app says that there is no cashless treatment.

**Expiry.** A policy is expired from the day after its last day. The desk's dates count if it has verified the policy, and otherwise the ones the patient entered. An hourly job asks the linked accounts once to update it.

**Claims.** Every minute a job asks for the claims that changed (`listClaimChanges`, with 10 minutes of overlap), and tells the linked accounts about new questions of the insurer, without the question itself. `claim_query_notices` holds which ones were announced. The patient can add documents until the insurer has decided. They go straight to the desk, and the backend keeps no copy.

**Uploads** must be JPEG, PNG or PDF files of at most 10 MB. The type is read from the content, whatever the phone says. How they are checked is under "Uploaded files" below. The app cannot download them again.

What a real adapter has to do:

- **`submitPolicy`** replaces an earlier version with the same `reference`, and the policy is then pending until the desk has looked at the new one.
- **`uploadClaimDocument`** tells the desk about the document, and must not attach the same `uploadId` twice.
- **A claim has a `query`** only while the question is open, with the time when it was asked. The question and the reason for a rejected policy must be texts for the patient.

## Uploaded files

`UploadInterceptor` checks every file before any other code sees it (`backend/src/uploads/`). Use it for every route that takes files. The file stays in memory until all of this is done:

1. **Type and size.** JPEG, PNG or PDF, at most 10 MB. The type is read from the content.
2. **Malware scan** through `MalwareScanner`. If the scanner cannot be reached, the upload is refused with 503: nothing gets in without a scan.
3. **Photos are saved anew** with only the picture, turned the right way up. The place, the phone and anything hidden behind the picture are gone. The details inside a PDF stay.

A harmful file is refused with `FILE_NOT_SAFE`, and the app asks for another one. The file is kept under `quarantine/` in the file storage for the security team. No code reads it. It is recorded as `upload.malware_found` in the audit log, with the name of the threat, and as a "Security:" line in the server log.

**Before going live:**

- Run a ClamAV daemon (`clamav/clamav`, with about 2 GB of memory and its own updates) in the private network. Set `MALWARE_SCANNER_ADAPTER=clamav` and `CLAMAV_HOST`. **The mock finds only the standard test file.**
- Give `quarantine/` a storage rule that deletes files after 30 days, and access for the security team only (task 14.1).

## Pharmacy orders

`/v1/pharmacy` has the branches with their delivery terms, the catalog, and the orders of the profile in `X-Profile-Id`. The code is in `backend/src/pharmacy/`. The catalog, the stock and the terms are read from `PharmacyPort` each time. The order itself is in our `pharmacy_orders` table, because the amounts, the payment and the patient's answers belong to the app. The pharmacy decides about everything else.

1. `POST orders` checks the stock, the prescription and the delivery terms, and saves the order with the prices of that moment. The phone chooses its ID, and never sends a price.
2. The patient pays with `POST /v1/payments`. An order that is not paid within an hour is given up.
3. Once the payment has arrived, a job sends the order to the pharmacy (`placeOrder`). The pharmacy never sees an unpaid order.
4. Every minute a job asks for the orders that changed (`listOrderChanges`, with an overlap), and tells the linked accounts about every new status. The notifications name no medicines.

**Refunds.** What is paid for an order is compared with what it costs now, and anything above that goes back. So a refund cannot happen twice when a job or an answer of the pharmacy is repeated. The delivery fee is fixed when the order is placed. It is refunded only when the order is cancelled or no item is left.

**Rejected prescriptions.** The pharmacist rejects single items, which puts the order on hold. These items are refunded at once. The patient can go on without them or cancel. After 24 hours without a decision the order is cancelled and refunded.

**Substitutes.** A substitute must have the same generic name, form and strength as the item. Any other one is ignored, with an error in the log. If it costs more, the patient pays the difference before it is used. If it costs less, the difference is refunded. Without an answer, or without the payment, the item is removed and refunded after 24 hours.

**Cancelling** works until the order is packed. The pharmacy decides which of the two came first. If it refuses, the app shows its phone number.

**Splitting.** Medicines that may only be picked up can go into an order of their own, with `pickupOrderId`. Both orders are then paid, followed and cancelled separately.

**Uploaded prescriptions** must be JPEG, PNG or PDF files of at most 10 MB. They are kept with the order, and deleted after a day if no order uses them. How they are checked is under "Uploaded files" below.

The feature flag `pharmacy` only stops new orders. Those already placed go on.

What a real adapter has to do:

- **`placeOrder`** must give the first order again when the same `reference` is sent twice. It may only answer `REJECTED` when there certainly is no order, because the patient then gets the money back. If there is any doubt, the answer is `UNAVAILABLE`.
- **`cancelOrder`** must refuse with `CONFLICT` once the order is packed, also when both happen at the same moment.
- **`updatedAt`** must change with every change to an order, also to a single item. Older news is ignored.
- **`message`** must be a text for the patient, for example why a prescription was rejected.
- **A rejected or removed item** is never taken back, because it has been refunded by then.
- **The pharmacist** decides whether a prescription is still valid. The backend only checks that there is one.

## Findings

Not started.

| Port             | HIS interface and endpoint | Notes |
| ---------------- | -------------------------- | ----- |
| `HisPatientPort` | To confirm                 |       |
| `SchedulingPort` | To confirm                 |       |
| `RecordsPort`    | To confirm                 |       |
| `BillingPort`    | To confirm                 |       |
| `PharmacyPort`   | To confirm                 |       |
| `InsurancePort`  | To confirm                 |       |

**VPN request:** not sent yet.
