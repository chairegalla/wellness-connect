# medication-management Specification

## Purpose

Helps patients and caregivers keep track of the medicines each profile takes, take doses on time and refill before running out.

## Requirements

### Requirement: Medication list
The system SHALL keep a medication list for each profile. Entries SHALL be added from hospital prescriptions or entered manually, with name, dosage, frequency, timing, start date and end date.

#### Scenario: Add from prescription
- **WHEN** a patient taps "Add to my medicines" on a prescription
- **THEN** each prescribed medicine is added with its dosage, frequency and duration

#### Scenario: Manual entry
- **WHEN** a patient manually adds a medicine with name, dosage and schedule
- **THEN** the medicine appears in the active profile's medication list

### Requirement: Dose reminders
The system SHALL send local notification reminders at each scheduled dose time for active medications. Reminders SHALL work without network connectivity.

#### Scenario: Dose due
- **WHEN** a scheduled dose time is reached
- **THEN** the device shows a reminder with the profile name, the medicine and the dose, plus "Taken" and "Skip" actions

#### Scenario: Course ended
- **WHEN** a medication's end date has passed
- **THEN** no further reminders are sent for it

### Requirement: Dose log
The system SHALL record each reminder as taken, skipped or missed, and show each medicine's adherence over the last 30 days.

#### Scenario: Mark taken
- **WHEN** a patient taps "Taken" on a reminder
- **THEN** the dose is logged as taken at that time

### Requirement: Refill alert
The system SHALL alert the patient when a medication's remaining supply falls to 3 days or fewer, and offer to reorder from the pharmacy.

#### Scenario: Low supply
- **WHEN** the remaining supply of a medicine reaches 3 days
- **THEN** the patient receives a refill alert with an "Order now" action

### Requirement: Drug allergy warning
The system SHALL warn when a medicine added to the list matches an allergy recorded on that profile.

#### Scenario: Allergy match
- **WHEN** a patient adds a medicine whose ingredient matches a recorded allergy
- **THEN** the system shows a warning before saving, and the patient must confirm to continue
