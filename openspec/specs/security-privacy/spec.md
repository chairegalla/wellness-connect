# security-privacy Specification

## Purpose

Sets the security and privacy protections that apply across the whole app and backend, so that patients' health data, identities and payments stay safe even when a device is lost, a token is stolen or a component is attacked.

## Requirements

### Requirement: Device and app integrity
The system SHALL check that requests come from a genuine, unmodified copy of the app, using the platform's attestation service. On a rooted or jailbroken device, the app SHALL warn the patient and SHALL block screens that show health data and payments, while emergency call, branch information and sign-out stay available.

#### Scenario: Modified app
- **WHEN** a request comes from an app copy that fails attestation
- **THEN** the backend rejects it, and the event is logged as a security event

#### Scenario: Rooted device
- **WHEN** a patient opens the app on a rooted or jailbroken device
- **THEN** the app explains the risk, blocks records, bills and payments, and keeps the emergency call action available

### Requirement: Signed app updates
The app SHALL install over-the-air updates only when they carry a valid signature from the hospital group's release key.

#### Scenario: Unsigned update
- **WHEN** the app receives an over-the-air update without a valid signature
- **THEN** it refuses the update and keeps running the installed version

### Requirement: Verified links
The app SHALL open links only from the hospital group's verified domains, and links SHALL NOT carry health data, tokens or OTPs.

#### Scenario: Link from an unverified domain
- **WHEN** a link from a domain that is not verified for the app is opened
- **THEN** the app does not handle it

### Requirement: Active sessions and new-device alerts
The system SHALL let a patient see every device signed in to their account, with device model, approximate location and last activity, and sign out any of them. The system SHALL notify the patient by SMS and push notification when the account is signed in on a new device.

#### Scenario: Lost phone
- **WHEN** a patient signs out a device from the active sessions list on another device
- **THEN** that device's session is revoked at once and its next request returns to the sign-in screen

#### Scenario: Sign-in on a new device
- **WHEN** the account is signed in on a device it has not used before
- **THEN** the patient receives an alert with the device model and time, and a way to sign that device out

### Requirement: Re-authentication for sensitive actions
The system SHALL require the device biometric check or the app PIN, even in an unlocked app, before: changing the mobile number, adding or linking a family member, revoking or granting access, downloading a data export, opening a report released after doctor review, and deleting the account. A successful check SHALL cover further sensitive actions for 5 minutes.

#### Scenario: Change mobile number
- **WHEN** a patient starts changing their mobile number
- **THEN** the app requires biometrics or the PIN before the OTP step starts

### Requirement: Stolen session detection
The system SHALL detect reuse of a refresh token that has already been exchanged, and SHALL then revoke every session of that account and require a new OTP sign-in.

#### Scenario: Refresh token reused
- **WHEN** a refresh token that was already used is presented again
- **THEN** all sessions of the account are revoked, the patient is notified, and the event is logged as a security event

### Requirement: OTP abuse protection
The system SHALL limit OTP requests to 5 per mobile number per hour and apply further limits per device and per network address. OTP messages SHALL state that hospital staff never ask for the code, and SHALL support automatic code reading by the app so patients do not have to type codes into other pages.

#### Scenario: Too many OTP requests
- **WHEN** a sixth OTP is requested for the same mobile number within an hour
- **THEN** the system refuses to send it and tells the user when they can try again

#### Scenario: Bulk OTP requests
- **WHEN** one device or network address requests OTPs for many different numbers
- **THEN** further requests from it are blocked and a security alert is raised

### Requirement: Access checks on every record
The system SHALL check, on every request, that the requested appointment, report, prescription, bill, order, policy, claim or document belongs to a profile linked to the signed-in account. A request for anything else SHALL get the same "not found" response as a record that does not exist, and SHALL be logged as a security event.

#### Scenario: Another patient's report
- **WHEN** a signed-in patient requests a report ID that belongs to an unlinked profile
- **THEN** the system responds "not found", returns no data, and logs a security event

### Requirement: Safe file uploads
The system SHALL accept uploads (prescriptions, insurance cards, claim documents) only as JPEG, PNG or PDF files up to 10 MB, SHALL scan every upload for malware before anyone can open it, and SHALL remove location and device metadata from photos.

#### Scenario: Infected file
- **WHEN** an uploaded file fails the malware scan
- **THEN** it is quarantined, never shown to staff or the patient, and the patient is asked to upload a different file

#### Scenario: Photo with location
- **WHEN** a patient uploads a photo that contains GPS location data
- **THEN** the stored file contains no location or device metadata

### Requirement: Tamper-proof audit trail
The system SHALL keep the audit log in write-once storage for at least 3 years, so that no one, including administrators, can change or delete entries. Access to the audit log SHALL be limited to named security and compliance staff, and each access SHALL itself be audited.

#### Scenario: Attempt to change an entry
- **WHEN** anyone tries to change or delete an audit entry within its retention period
- **THEN** the storage refuses the change, and a security alert is raised

### Requirement: Encryption and key management
The system SHALL encrypt all data in transit with TLS 1.2 or later and all stored data with AES-256, using keys held in a managed key service. Token signing keys SHALL be rotated at least once a year and at once after any suspected exposure. Data export files SHALL be encrypted.

#### Scenario: Signing key rotated
- **WHEN** the token signing key is rotated
- **THEN** new tokens use the new key, and tokens signed with the old key stay valid only until they expire

### Requirement: Security monitoring and breach response
The system SHALL raise alerts for suspicious activity, including bulk record access by one account, repeated failed access checks, OTP abuse and unusual administrator activity. The hospital group SHALL report cyber security incidents to CERT-In within 6 hours of noticing them, and SHALL notify the Data Protection Board and affected patients of personal data breaches as the DPDP Act and its rules require. Security logs SHALL be kept in India for at least 180 days.

#### Scenario: Bulk record access
- **WHEN** one account views or downloads far more records than its linked profiles normally produce
- **THEN** the security team is alerted and the account's sessions can be revoked

#### Scenario: Patients affected by a breach
- **WHEN** a personal data breach affecting patients is confirmed
- **THEN** each affected patient is told what happened, what data was involved and what they should do, by SMS and in the app

### Requirement: Data retention
The system SHALL keep each kind of app data only for its documented retention period and then delete it automatically: OTP records 24 hours, notification inbox 90 days, problem reports 1 year, closed sessions 1 year, and app data of a deleted account 30 days, unless the law requires longer.

#### Scenario: Retention period ends
- **WHEN** a record passes its retention period
- **THEN** the nightly retention job deletes it, and the deletion count is logged

### Requirement: Third-party code and analytics
The app SHALL NOT include advertising or third-party tracking SDKs. Product analytics and crash reports SHALL NOT include health data, names, mobile numbers or hospital IDs.

#### Scenario: Analytics event
- **WHEN** a patient opens a report
- **THEN** any analytics event records only the screen name, without the report, the patient or the result

### Requirement: Children's data
The system SHALL record a parent or guardian's verifiable consent, with the consent text version and timestamp, before processing the data of a family member under 18, and SHALL NOT use children's data for promotions or behavioural tracking.

#### Scenario: Adding a child
- **WHEN** an account holder adds a family member under 18
- **THEN** the account holder must confirm with an OTP that they are the parent or legal guardian and consent to the processing, before the profile is created

### Requirement: Sharing documents outside the app
The system SHALL tell the patient, before a document leaves the app through the share sheet, that the shared copy is no longer protected by the app.

#### Scenario: Share a report
- **WHEN** a patient taps share on a report for the first time
- **THEN** the app explains that the shared PDF can be read by anyone who receives it, and the patient can choose not to show the message again

### Requirement: Staff and system access
Access to production systems SHALL require multi-factor sign-in and SHALL follow least privilege. No one SHALL have standing access to production patient data; emergency access SHALL be time-limited, approved and logged.

#### Scenario: Emergency production access
- **WHEN** an engineer needs access to the production database to fix an incident
- **THEN** access is granted for a limited time after approval, every action is logged, and the access is reviewed afterwards
