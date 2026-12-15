# doctor-directory Specification

## Purpose

Helps patients find the right doctor across every Wellness Hospital Group branch, by specialty, name, branch, language and availability.

## Requirements

### Requirement: Doctor search
The system SHALL let patients search doctors by name, specialty or symptom keyword across all branches.

#### Scenario: Search by specialty
- **WHEN** a patient searches for "Cardiology"
- **THEN** the system lists the cardiologists from all branches, with name, photo, qualifications, branch and next available slot

#### Scenario: No results
- **WHEN** a search matches no doctors
- **THEN** the system says there were no matches and suggests related specialties

### Requirement: Search filters
The system SHALL let patients filter doctor results by branch, specialty, consultation type (in-person or video), language spoken, gender and fee range.

#### Scenario: Filter by video consultation
- **WHEN** a patient applies the "Video consultation" filter
- **THEN** only doctors who offer video consultations are listed

### Requirement: Doctor profile
The system SHALL show a doctor profile with qualifications, experience, languages, branch locations, consultation fees per type, and available slots for the next 14 days.

#### Scenario: View profile
- **WHEN** a patient opens a doctor from the results
- **THEN** the profile shows these details and a "Book appointment" action

### Requirement: Branch information
The system SHALL list all hospital branches with address, phone, map location and the departments available.

#### Scenario: Navigate to branch
- **WHEN** a patient taps a branch's map location
- **THEN** the device's maps app opens with directions to that branch
