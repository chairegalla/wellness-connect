# insurance-details Specification

## Purpose

Lets patients keep their health insurance policies in the app, see what is covered at hospital-group branches, and follow their claims and cashless pre-authorizations.

## Requirements

### Requirement: Add insurance policy
The system SHALL let a patient add one or more insurance policies to a profile. Each policy has an insurer or third-party administrator (TPA), a policy number, the policyholder's name, a validity period and images of the front and back of the card.

#### Scenario: Add policy
- **WHEN** a patient enters the policy details, attaches the card images and saves
- **THEN** the policy is saved to the active profile and sent to the hospital insurance desk for verification

#### Scenario: Insurer not empanelled
- **WHEN** the selected insurer is not empanelled with the hospital group
- **THEN** the system saves the policy and states that cashless treatment is not available with that insurer

### Requirement: Policy verification status
The system SHALL show each policy's verification status: pending, verified, rejected with a reason, or expired.

#### Scenario: Policy expired
- **WHEN** a policy's validity end date passes
- **THEN** the policy shows as expired, and the patient is prompted to update it

### Requirement: Coverage summary
The system SHALL show the coverage summary that the insurance desk records for a verified policy: sum insured, balance remaining where known, co-pay percentage and room-rent limit.

#### Scenario: View coverage
- **WHEN** a patient opens a verified policy
- **THEN** the coverage summary is shown, together with the date it was last updated

### Requirement: Claims and pre-authorization tracking
The system SHALL list the cashless pre-authorizations and claims for the active profile, with their type (cashless or reimbursement) and status: submitted, query raised, approved with amount, partially approved, rejected or settled.

#### Scenario: Claim type shown
- **WHEN** a patient opens their claims list
- **THEN** each claim is labelled cashless or reimbursement

#### Scenario: Insurer raises a query
- **WHEN** the insurer raises a query on a claim
- **THEN** the patient receives a notification, and the claim shows the query text and any requested documents

### Requirement: Claim document upload
The system SHALL let patients upload documents that the insurer requests for an open claim or pre-authorization.

#### Scenario: Upload requested document
- **WHEN** a patient uploads a requested document to an open claim
- **THEN** the document is attached to the claim, and the insurance desk is notified

### Requirement: Reimbursement claim documents
The system SHALL let a patient whose treatment was not cashless download, in one action, the hospital documents an insurer needs for a reimbursement claim: the final bill, payment receipts, the discharge summary and the related reports and prescriptions.

#### Scenario: Download claim pack
- **WHEN** a patient taps "Download claim documents" on a paid admission or visit
- **THEN** the system provides those documents as a single PDF, and the download is recorded in the audit log

### Requirement: Insurance applied to bills
The system SHALL show, on each bill, the amount covered by an approved claim separately from the patient's payable amount.

#### Scenario: Partially covered bill
- **WHEN** a bill has an approved claim covering part of it
- **THEN** the bill shows the insurance-covered amount, and only the remainder is payable
