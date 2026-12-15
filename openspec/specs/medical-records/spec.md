# medical-records Specification

## Purpose

Gives patients secure access to their lab reports, prescriptions and visit history from every branch of the hospital group.

## Requirements

### Requirement: Lab reports
The system SHALL list the active profile's lab and imaging reports, newest first, and show their status: pending, partial or final.

#### Scenario: View final report
- **WHEN** a patient opens a final report
- **THEN** the system shows the results with reference ranges, and flags any out-of-range values

#### Scenario: Report not ready
- **WHEN** a patient opens a pending report
- **THEN** the system shows the expected availability time, not results

### Requirement: Sensitive results held for doctor review
The system SHALL withhold the results of reports in the hospital's configured sensitive categories, such as HIV tests, biopsies and cancer markers, until the ordering doctor marks the report as released to the patient.

#### Scenario: Sensitive report finalized
- **WHEN** a report in a sensitive category becomes final but has not been released
- **THEN** the report is listed as "Awaiting doctor review", with no result values, and the patient is advised that their doctor will discuss it with them

#### Scenario: Doctor releases the report
- **WHEN** the ordering doctor releases a sensitive report
- **THEN** the results become visible in the app, and the release notification is sent

### Requirement: New report notification
The system SHALL send a push notification when a report for any of the account's profiles becomes final, or, for a sensitive report, when it is released.

#### Scenario: Report finalized
- **WHEN** the lab finalizes a report
- **THEN** the account holder receives a notification naming the profile and the test. The notification SHALL NOT include result values.

### Requirement: Prescriptions
The system SHALL list prescriptions issued to the active profile. Each SHALL show the doctor, the date and every medicine with its dosage, frequency and duration.

#### Scenario: Refill from prescription
- **WHEN** a patient views a prescription that has refillable medicines
- **THEN** the system offers an "Order from pharmacy" action

### Requirement: Visit history
The system SHALL list the active profile's past outpatient visits, admissions and discharge summaries across all branches.

#### Scenario: View discharge summary
- **WHEN** a patient opens a past admission
- **THEN** the system shows the discharge summary document

### Requirement: Document download and share
The system SHALL let patients download any report, prescription or discharge summary as a PDF and share it through the device share sheet.

#### Scenario: Share report
- **WHEN** a patient taps share on a report
- **THEN** the device share sheet opens with the PDF attached

### Requirement: Record access audit
The system SHALL log every view and download of a medical record, with the account, the profile, the record ID and a timestamp.

#### Scenario: View logged
- **WHEN** a patient views a lab report
- **THEN** an audit entry is recorded on the server
