# Spec Delta

## Purpose

Lets one account holder manage care for dependent family members, such as children and elderly parents, from a single app login.

## ADDED Requirements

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
