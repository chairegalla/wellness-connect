# family-profiles Specification

## Purpose

Lets one account holder manage care for dependent family members, such as children and elderly parents, from a single app login.

## Requirements

### Requirement: Add family member
The system SHALL let an account holder add up to 6 family-member profiles, each with a name, date of birth, gender and relationship.

#### Scenario: Add a child
- **WHEN** an account holder adds a family member with the required fields
- **THEN** the system creates the profile and links or creates that person's hospital record

#### Scenario: Limit reached
- **WHEN** an account holder who already has 6 family members tries to add another
- **THEN** the system rejects the request and explains the limit

### Requirement: Link adult family member with consent
The system SHALL require OTP consent from an adult family member (18 or older) who has their own mobile number before linking that person's existing hospital record.

#### Scenario: Adult consents
- **WHEN** an account holder adds an adult family member and that member enters the OTP sent to their own mobile
- **THEN** the system links the member's existing hospital record to the account holder

#### Scenario: Adult does not consent
- **WHEN** the OTP is not verified within 10 minutes
- **THEN** the system does not link the record

### Requirement: Active profile switching
The system SHALL let the account holder switch the active profile. Appointments, records, bills, orders, medications and insurance SHALL then show data for the active profile only.

#### Scenario: Switch to a family member
- **WHEN** the account holder selects a family member's profile
- **THEN** every feature screen shows only that member's data, and a banner names the active profile

### Requirement: Remove family member
The system SHALL let the account holder remove a family-member profile from their account. The member's hospital record SHALL remain.

#### Scenario: Remove member
- **WHEN** the account holder removes a family member
- **THEN** that member's data is no longer reachable from the account

### Requirement: Shared family members
The system SHALL let the same family member be linked to more than one account, for example a child linked to both parents. Each link SHALL be created and removed independently. Profile data, such as the medication list, SHALL be the same for every linked account, while dose reminders SHALL be set per device.

#### Scenario: Second parent links a child
- **WHEN** a second account holder adds a child whose hospital record is already linked to another account
- **THEN** the system links the record to the second account too, notifies the first account holder, and both see the same records, appointments and bills for the child

#### Scenario: One link removed
- **WHEN** one account holder removes a shared family member
- **THEN** the other account holder's link is not affected

### Requirement: Member revokes access
The system SHALL let an adult family member who has their own app account see which accounts can access their data, and revoke any of those links.

#### Scenario: Member revokes a link
- **WHEN** an adult member revokes an account holder's access from their own account
- **THEN** the link is removed at once, the account holder is notified, and the member's data is no longer reachable from that account

### Requirement: Dependent turns 18
The system SHALL notify the account holder when a dependent family member turns 18. If that member has their own mobile number on record, the account holder's access SHALL end 90 days after the 18th birthday unless the member gives OTP consent to keep the link. If the number becomes known later, the access SHALL NOT end before 30 days have passed since then.

#### Scenario: Member consents to keep the link
- **WHEN** a member who has turned 18 enters the OTP sent to their own mobile within the 90 days
- **THEN** the link continues, as for any adult family member

#### Scenario: No consent within 90 days
- **WHEN** 90 days pass after the 18th birthday without the member's consent
- **THEN** the link is removed, the account holder is notified, and the member is invited by SMS to register their own account

#### Scenario: Member has no mobile number of their own
- **WHEN** a dependent turns 18 and has no mobile number of their own on record
- **THEN** the link continues, and the account holder is reminded to add the member's mobile number when they get one

#### Scenario: Number becomes known late
- **WHEN** the member's own mobile number becomes known more than 60 days after the 18th birthday
- **THEN** the member has 30 days from then to give consent before the link is removed

#### Scenario: Member registers after the invitation
- **WHEN** a member registers with the mobile number the account holder gave for them, and the name and date of birth fit
- **THEN** the account is linked to the member's existing hospital record, even if the hospital still has a parent's number
