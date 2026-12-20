# When something goes wrong with security or patient data

For whoever is on call, and for the hospital's privacy and legal contacts. It covers what to do in which order, whom to tell and by when.

**An incident** is anything that may have exposed, changed or blocked patient data or our systems: a stolen phone or password of a staff member, a leaked key, malware, someone copying records, or an attack that takes the app down. If you are not sure, treat it as one.

> **Not ready yet.** The hospital has to fill in the names below and have a lawyer confirm the deadlines. The team also has to practise this once before launch (see the end).

## Who does what

| Role                | Does                                                           | Name and phone |
| ------------------- | -------------------------------------------------------------- | -------------- |
| Incident lead       | Decides, keeps the timeline, and is the only one who closes it | _to fill in_   |
| Engineer on call    | Stops the damage and keeps the evidence                        | _to fill in_   |
| Privacy contact     | Reports to the Data Protection Board and informs patients      | _to fill in_   |
| Legal contact       | Confirms what must be reported, and reads every report         | _to fill in_   |
| CERT-In contact     | Our registered point of contact, reports to CERT-In            | _to fill in_   |
| Hospital management | Speaks to the press. Nobody else does                          | _to fill in_   |

## The clock

The time starts **when anyone of us notices**, not when the cause is known. Write that time down first, in IST.

| By when           | What                                                                                                                   | Who             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------- |
| **6 hours**       | Report to CERT-In. Send what is known, and say that more will follow                                                   | CERT-In contact |
| **Without delay** | If personal data is involved: first notice to the Data Protection Board, and a notice to every affected patient        | Privacy contact |
| **72 hours**      | Detailed report to the Board: the facts, the cause, what was done, who caused it if known, and the notices to patients | Privacy contact |

- **CERT-In:** incident@cert-in.org.in, phone 1800-11-4949. The form is on [cert-in.org.in](https://www.cert-in.org.in). The rule is the direction of 28 April 2022 under section 70B of the IT Act.
- **Data Protection Board:** section 8(6) of the DPDP Act and rule 7 of the DPDP Rules, 2025, which apply from **13 May 2027**. Check the Board's website for how to file. Until then, ask the legal contact, and inform patients anyway.

There is no lower limit: a breach that affects one patient counts too.

## The first hour

1. **Write down** the time, what was seen and who saw it. Start a timeline and add every step with its time.
2. **Call the incident lead.** Do not discuss patient data in chat groups.
3. **Stop the damage** with the table below. Prefer steps that can be undone.
4. **Keep the evidence.** Do not delete, restart or reinstall anything before its logs and a snapshot are saved. The audit log has a copy that nobody can change ([security.md](security.md#the-audit-log)).
5. **Decide** together with the privacy contact: is personal data involved? Whose, and what? This decides who has to be told.

| What happened                               | What to do                                                                                                                                                  |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One account is misused                      | End its sessions (below). Call the patient on the number in the hospital's records                                                                          |
| `JWT_SECRET` leaked                         | Set a new one **without** keeping the old one ([security.md](security.md#changing-the-key-for-tokens)). Patients notice nothing: the app gets new tokens    |
| Another key or password leaked              | Make a new one at the provider, deploy it, then switch the old one off. Check in the provider's log how the old one was used                                |
| `POLICY_NUMBER_KEY` leaked                  | Call a developer. The stored policy numbers have to be encrypted again, and there is no tool for that yet                                                   |
| A part of the app is the problem            | Add it to `FEATURES_OFF`: telehealth, payments, records, pharmacy, medications or insurance                                                                 |
| The whole app has to stop                   | Set `MAINTENANCE_STARTS_AT`. Tell the branches first, because patients will call them                                                                       |
| A released app version is the problem       | Raise `APP_MINIMUM_VERSION` once a fixed version is in the stores                                                                                           |
| Malware in an upload                        | Nothing urgent: the file was refused and put aside. Look at who sent it, and whether there are more                                                         |
| The hospital information system is affected | Call the hospital's IT team. If it could spread to us, have them cut the connection between us. The app then says that the hospital system is not available |

**Ending the sessions of an account.** There is no screen for staff yet, so this needs access to the production database. The account ID is in the alert.

```sql
UPDATE sessions SET ended_at = now(), end_reason = 'SIGNED_OUT_REMOTELY'
WHERE account_id = '<account id>' AND ended_at IS NULL;
```

It works at once, on every phone. The patient can sign in again with a code on their number. If the number itself is in the wrong hands, also set `status = 'DISABLED', disabled_at = now()` in `accounts`.

## Finding out who is affected

Every view, download and refused request is in `audit_log`, with the account, the profile, the record and the network address.

```sql
-- Whose data did this account open, and when?
SELECT profile_id, action, entity_id, occurred_at, ip_address
FROM audit_log
WHERE actor_id = '<account id>' AND occurred_at >= '<start>'
ORDER BY occurred_at;

-- Who opened the data of this patient?
SELECT actor_type, actor_id, action, count(*), min(occurred_at), max(occurred_at)
FROM audit_log
WHERE profile_id = '<profile id>' AND occurred_at >= '<start>'
GROUP BY 1, 2, 3;
```

Count a patient as affected if you cannot rule it out. Keep the list of affected people out of email and chat.

## Telling patients

Tell each affected patient by SMS and in the app, in plain words: what happened, which data of theirs, what it can mean for them, what we did, what they should do, and whom to call. Do not name medical details in the SMS.

> **SMS:** Wellness Hospitals: on {date} someone may have seen your {data, such as "contact details"}. We have stopped it. Please read the message in the Wellness Hospitals app, or call {phone}. We will never ask for a code or a payment about this.

> **In the app:** On {date} we noticed that {what happened, in one sentence}. This concerns your {data}. {What it can mean.} We have {what we did}. Please {what to do}. Questions: {name}, {phone}. We are sorry.

Two things are missing for this:

- Indian operators only deliver SMS texts that were registered before. **Register the text above now**, not on the day.
- There is no tool to send a message to a list of patients. Until there is one, a developer has to do it, or the branches have to call.

## Afterwards

Within two weeks, the incident lead writes down the timeline, the cause, what worked and what did not, and who does what by when so that it does not happen again. It is about the system, not about blame. Keep this with the reports for at least 3 years.

## Practising

Once before launch and then every year, go through one of these cases at a table, with the real people and phone numbers, and without touching production:

1. At 9 pm an alert says that one account opened over 100 records within an hour.
2. A developer finds the production database password in a public repository. It has been there for 10 days.
3. A patient calls: "I can see the reports of somebody else."

Check that everyone can be reached, that the CERT-In report could be sent within 6 hours, and that the two queries above can be run. Write the result here:

| Date | Case | Who took part | What we have to change |
| ---- | ---- | ------------- | ---------------------- |
|      |      |               |                        |
