# patient-accounts Specification

## Purpose

Lets patients create an account, sign in securely and manage their own profile. Every other feature of the Wellness Connect app depends on this account.

## Requirements

### Requirement: Mobile number registration
The system SHALL let a new patient register with a mobile number that is verified by a one-time password (OTP), plus their full name, date of birth and gender. The mobile number SHALL be an Indian number (+91), and the account holder SHALL be 18 or older. Younger patients are added as family members to a parent or guardian's account. A patient SHALL be able to choose the branch that registers them if they have no hospital record yet; the main branch is used if they do not choose.

#### Scenario: Successful registration
- **WHEN** a new user enters a valid mobile number, enters the correct OTP and submits the required profile fields
- **THEN** the system creates a patient account, links or creates the patient's hospital record, and signs the user in

#### Scenario: New patient chooses a branch
- **WHEN** a user with no existing hospital record chooses a branch while registering
- **THEN** the system creates their hospital record at that branch

#### Scenario: Under 18
- **WHEN** a person under 18 tries to register
- **THEN** the system does not create an account

#### Scenario: Foreign mobile number
- **WHEN** a user enters a mobile number that does not start with +91
- **THEN** the system does not send an OTP

#### Scenario: Incorrect OTP
- **WHEN** a user enters an incorrect OTP
- **THEN** the system rejects it and shows how many attempts remain

#### Scenario: OTP attempt limit
- **WHEN** a user enters an incorrect OTP 5 times for the same mobile number
- **THEN** the system blocks OTP verification for that number for 15 minutes

### Requirement: Existing hospital record linking
The system SHALL link a new account to an existing hospital patient record when the verified mobile number and date of birth match that record. It SHALL NOT create a duplicate record in that case.

#### Scenario: Matching record found
- **WHEN** a registering user's verified mobile number and date of birth match an existing hospital record
- **THEN** the account is linked to that record and the patient's existing hospital ID is shown

### Requirement: Sign-in
The system SHALL let a registered patient sign in with their mobile number and an OTP.

#### Scenario: Successful sign-in
- **WHEN** a registered patient enters their mobile number and the correct OTP
- **THEN** the system signs them in and shows the home screen

#### Scenario: Unregistered number
- **WHEN** a user tries to sign in with a mobile number that has no account
- **THEN** the system offers to start registration

### Requirement: App lock with biometrics or PIN
The system SHALL require a device biometric check or a 4-digit app PIN to unlock the app after it has been in the background for more than 5 minutes.

#### Scenario: Unlock after inactivity
- **WHEN** the app returns to the foreground after more than 5 minutes in the background
- **THEN** the system requires a biometric check or the app PIN before showing any patient data

#### Scenario: Biometrics unavailable
- **WHEN** the device has no biometric enrolled
- **THEN** the system requires the app PIN instead

### Requirement: Session expiry
The system SHALL end the session after 30 days without use, or as soon as the patient signs out. After that, a new OTP sign-in is required.

#### Scenario: Sign-out
- **WHEN** a patient signs out
- **THEN** the system revokes the session on the server and removes cached patient data from the device

### Requirement: Profile management
The system SHALL let a patient view and update their email address, postal address, blood group, allergies and emergency contact.

#### Scenario: Update allergies
- **WHEN** a patient adds an allergy to their profile and saves
- **THEN** the allergy is saved and shown on their profile

#### Scenario: Change mobile number
- **WHEN** a patient changes their mobile number
- **THEN** the system requires OTP verification of the new number before applying the change

### Requirement: Consent capture
The system SHALL record the patient's acceptance of the terms of use and the privacy policy, with the policy versions and a timestamp, before account creation finishes.

#### Scenario: Consent required
- **WHEN** a user tries to finish registration without accepting the terms and the privacy policy
- **THEN** the system does not create the account

### Requirement: Account deletion
The system SHALL let a patient request deletion of their app account from within the app. Before the patient confirms, the system SHALL list the upcoming appointments, open pharmacy orders and family profiles that the deletion affects.

#### Scenario: Deletion request
- **WHEN** a patient confirms account deletion
- **THEN** the system signs them out, disables the app account and records the deletion request. Hospital clinical records are kept as the law requires.

#### Scenario: Upcoming bookings and open orders
- **WHEN** a patient with upcoming appointments or open pharmacy orders confirms deletion
- **THEN** the system cancels them, starts refunds for prepaid amounts under the usual cancellation rules, and sends the refund status by SMS

#### Scenario: Family profiles on deletion
- **WHEN** an account holder with family profiles confirms deletion
- **THEN** every family link on the account is removed, other accounts linked to the same family members keep their access, and all hospital records remain

#### Scenario: App data erased
- **WHEN** 30 days have passed since a deletion request
- **THEN** the system erases the account's app-only data (profile details, medication lists, dose logs, device tokens and notification history), keeping only the audit and payment records the law requires

### Requirement: Consent withdrawal
The system SHALL let a patient see every consent they have given, with its version and date, and withdraw any optional consent at any time. Withdrawing a consent that the app needs in order to work SHALL be handled as an account deletion request.

#### Scenario: Withdraw optional consent
- **WHEN** a patient withdraws consent to promotional messages
- **THEN** the system records the withdrawal with a timestamp and stops sending those messages

#### Scenario: Withdraw required consent
- **WHEN** a patient withdraws consent to the privacy policy
- **THEN** the system explains that the app cannot be used without it and, if the patient confirms, starts account deletion

### Requirement: Personal data export
The system SHALL let a patient request a copy of the personal data the app holds about them and the dependent profiles they manage.

#### Scenario: Export ready
- **WHEN** a patient requests a data export
- **THEN** within 72 hours the system notifies the patient that a download is ready in the app, containing their profile, consents, appointments, payments, medication lists and dose logs. The download expires after 7 days.

#### Scenario: Re-verification before download
- **WHEN** a patient opens a ready data export
- **THEN** the system requires OTP verification before the download starts
