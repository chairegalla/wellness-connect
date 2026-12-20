# Hospital system integration

**Status:** the interfaces of the hospital information system (HIS) are not known yet. Until they are, the backend runs on mock data. This page explains how the mocks work, how to switch to a real service, and what we need from the hospital's IT team. It will hold the findings of OpenSpec task 2.5.

## Working with mock data

The backend never talks to an outside system directly. Each one sits behind a port, and a setting chooses which adapter answers it. Every port uses its mock unless told otherwise, so local and dev environments need no setup.

| Port             | Setting                   | Covers                                           |
| ---------------- | ------------------------- | ------------------------------------------------ |
| `HisPatientPort` | `HIS_PATIENT_ADAPTER`     | Finding, reading and registering patients        |
| `SchedulingPort` | `SCHEDULING_ADAPTER`      | Branches, doctors, slots, holds and appointments |
| `RecordsPort`    | `RECORDS_ADAPTER`         | Lab reports, prescriptions and visits            |
| `BillingPort`    | `BILLING_ADAPTER`         | Bills, advance deposits, payments and receipts   |
| `PharmacyPort`   | `PHARMACY_ADAPTER`        | Medicine catalog, stock and orders               |
| `InsurancePort`  | `INSURANCE_ADAPTER`       | Insurers, policy checks and claims               |
| `PaymentGateway` | `PAYMENT_GATEWAY_ADAPTER` | Payment orders, webhooks and refunds             |
| `VideoProvider`  | `VIDEO_ADAPTER`           | Video rooms and join tokens                      |
| `OtpSender`      | `OTP_ADAPTER`             | OTP text messages                                |
| `SmsSender`      | `SMS_ADAPTER`             | Service messages by SMS, such as refund updates  |
| `PushSender`     | `PUSH_ADAPTER`            | Push notifications                               |
| `FileStorage`    | `FILE_STORAGE_ADAPTER`    | Private files with short-lived download links    |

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
17. Can our backend record an online payment against a bill, with the gateway's payment ID as the key? If the answer gets lost on the way, can we safely send the same payment again? Does the HIS refuse a payment that is more than what is due?
18. Does the HIS make a PDF receipt for such a payment?
19. How should a consultation fee that was paid online be recorded? Today the backend only books the appointment, so the branch cannot see in the HIS that the fee is paid.
20. Can we get a list of the payments on a bill, including those made at the counter? Until then the app shows their total, and lists only the payments made in the app.
21. Can we ask for all open advance deposit requests in one call, or be told about new ones? Does the final bill list the deposits that it deducts, and what happens to a deposit that is larger than the final bill?
22. For each line of a bill, can we get the GST rate, the GST amount and the HSN or SAC code? May the bill number serve as the number of the GST tax invoice (at most 16 characters, without gaps within a financial year), or does the HIS issue its own invoices? The hospital's accountant has to approve the invoice layout.

17. Can we ask for all appointments that were booked or changed since a given time? Does the HIS record whether the hospital or the patient made the change, when, and a coded reason?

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

**No-show.** The branch records a missed visit in the HIS. For a video consultation the backend does it: a check is planned in `video_no_show_checks` for 30 minutes after the start, when patients can no longer join. If the patient has not joined by then, a job marks the appointment in the HIS and tells every linked account. The fee is kept in both cases.

**Changes.** `POST /v1/appointments/:id/reschedule` and `.../cancel` work until 2 hours before the start. After that the answer is 409 `TOO_LATE_TO_CHANGE`, with the branch's phone number.

- A move keeps the doctor and the consultation type. A paid appointment cannot move to a branch with a different fee (`FEE_DIFFERS`).
- A cancellation refunds whatever was paid, in full. The refund is recorded before the HIS is asked to cancel, and a job sends it afterwards. If the HIS gives no answer, the job finds out later whether the appointment was cancelled, and sends or drops the refund.

**Reminders.** Every account linked to the patient is reminded 24 hours and 2 hours before the start, in the inbox and by push. The reminders to come are in `appointment_reminders`, and a job sends the due ones every minute. It first checks the appointment in the HIS, so nobody is reminded of one that was cancelled.

**Changes made by the hospital.** Every minute a job asks the HIS for the appointments that were booked or changed since the last time (`SchedulingPort.listChangedAppointments`, with 5 minutes of overlap). `sync_positions` keeps how far it got, and `hospital_changes` what patients have been told, so nothing is told twice or lost.

- Appointments booked at a branch, by phone or on the website get reminders too.
- If the hospital cancels an appointment, every linked account gets an inbox message, a push and an SMS, and whatever was paid is refunded in full. `GET /v1/appointments/:id/alternatives` suggests other times with the same doctor and with other doctors of the specialty.
- If the hospital moves one, the patient is asked to accept the new time (`POST /v1/appointments/:id/accept`). Until then they can cancel it with a full refund, also within the 2 hours before the start.

The adapter must say who made a change: `hospitalChange` is only for changes by the hospital, with a coded reason, never free text, which could hold health information. The two SMS texts have to be registered with the operator before launch.

## Payments

Bills stay in the HIS and are read each time. The payments made in the app are in our `payment_attempts` table, one row per try, and the refunds in `refunds`. The code is in `backend/src/payments/`.

1. `POST /v1/payments` with `purpose` (`BILL`, `DEPOSIT` or `APPOINTMENT`) and `targetId` (the bill, the deposit, or the hold of a booking) creates an order at the gateway. For a bill or deposit the app also sends `amountPaise`, which is checked against what the HIS says is due. The price of an appointment always comes from the server. A database rule allows one attempt in progress for the same thing.
2. The app opens the gateway's checkout with that order.
3. The gateway sends a webhook to `POST /v1/payments/webhook`. If its signature is right, a job asks the gateway which payments the order has. Nothing in the webhook itself is believed, so a repeated or unknown one is harmless. The same question is asked when the app reads the payment, and every minute for payments that no webhook has settled.
4. Once the gateway says that the money was taken, the payment is `PAID`. A job then records it in the HIS, or books the held slot, and saves the `outcome`. While the HIS is down the job is repeated, and a sweep every minute starts it again if Redis has lost it.

An attempt that nobody begins to pay ends after `PAYMENT_TIMEOUT_MINUTES` (30), or when the held slot is released. One that the bank is still working on never ends by itself.

**Money we cannot use is refunded in full**, and the patient is told: the HIS refuses the payment, for example because the bill was paid at the counter; the slot was released, or the appointment cancelled, before the payment arrived; the same order or slot was paid twice; or the amount is not the one we asked for. A payment that had failed and is confirmed late still counts as paid. An hourly job looks for those for 3 days, and asks the gateway how the refunds are getting on.

A refund that the gateway refuses is logged as an error, and the patient is asked to contact the branch. **Billing staff have to handle it.**

**Part payments.** A bill or deposit can be paid in parts of at least `MIN_PART_PAYMENT_RUPEES` (100). When less than that is due, all of it has to be paid.

**Advance deposits.** Every 5 minutes a job reads the open requests of all patients and tells the linked accounts about new ones, without saying that the patient is in hospital. Which ones they have heard of is in `deposit_notices`. The final bill deducts the deposits paid. From then on a deposit takes no more payments, and one that arrives later is refunded.

**Receipts.** Those for bills and deposits come from the HIS. For a consultation fee the backend makes the PDF itself. For a bill with taxable items it makes a GST tax invoice instead, from the lines of the bill, with the bill number as the invoice number. Each payment for such a bill gives the same invoice with that payment on it. The tax is split into CGST and SGST, as every branch is in Telangana. The PDFs can only show Latin letters: others in a name become question marks.

What a real adapter has to do:

- **`BillingPort.postPayment`** must give the first receipt when the same payment is posted again. It may only answer `REJECTED`, `CONFLICT` or `NOT_FOUND` when the payment was certainly not recorded, because the patient then gets the money back. If there is any doubt, the answer is `UNAVAILABLE`.
- **`BillingPort`** must refuse a payment for more than what is due, also for a deposit, and any payment for a deposit whose final bill has been issued. A `Bill` must add up: the total less the insurance, the deposits and the payments is the balance.
- **`PaymentGateway`** must take the money at once when the bank allows it (automatic capture), and must give the same order or refund when asked again with the same key. Razorpay orders have no such key, so the adapter has to look for an order with the same `receipt` first.
- **`listOrderPayments`** must report a payment that the patient walked away from as `failed` in the end. As long as it says `created` or `authorized`, the bill cannot be paid again.
- The checkout in the app must not retry by itself after a failure. The app asks for a new payment instead.

With the mock gateway, `POST /v1/mock-checkout/:gatewayOrderId` with `{"result": "captured"}` stands in for the checkout. The result can also be `failed`, or `created` for a payment that is still on its way.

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
