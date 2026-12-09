# Spec Delta

## Purpose

Lets patients create an account, sign in securely and manage their own profile. Every other feature of the Wellness Connect app depends on this account.

## ADDED Requirements

### Requirement: Mobile number registration
The system SHALL let a new patient register with a mobile number that is verified by a one-time password (OTP), plus their full name, date of birth and gender.

#### Scenario: Successful registration
- **WHEN** a new user enters a valid mobile number, enters the correct OTP and submits the required profile fields
- **THEN** the system creates a patient account, links or creates the patient's hospital record, and signs the user in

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
The system SHALL let a patient view and update their contact details, address, blood group, allergies and emergency contact.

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
The system SHALL let a patient request deletion of their app account from within the app.

#### Scenario: Deletion request
- **WHEN** a patient confirms account deletion
- **THEN** the system signs them out, disables the app account and records the deletion request. Hospital clinical records are kept as the law requires.
