# Spec Delta

## Purpose

Lets patients consult a hospital-group doctor over secure video for a booked video appointment, and receive the outcome in their records.

## ADDED Requirements

### Requirement: Join consultation
The system SHALL let a patient join the video room for a confirmed, paid video appointment from 10 minutes before the start time until 30 minutes after.

#### Scenario: Join on time
- **WHEN** a patient taps "Join" within the join window
- **THEN** the app checks camera and microphone permissions and places the patient in a waiting room until the doctor joins

#### Scenario: Too early
- **WHEN** a patient opens the appointment more than 10 minutes before the start
- **THEN** the "Join" action is disabled, and the app shows when it will become available

### Requirement: Device check
The system SHALL check camera, microphone and network quality before the patient enters the waiting room.

#### Scenario: Permission denied
- **WHEN** camera or microphone permission is denied
- **THEN** the app explains why the permission is needed and links to the device settings

### Requirement: Secure call
The system SHALL encrypt video sessions in transit. Only the booked patient and the assigned doctor SHALL be able to join. Calls SHALL NOT be recorded.

#### Scenario: Unauthorized join
- **WHEN** anyone other than the booked patient or the assigned doctor tries to join the room
- **THEN** the system refuses entry

### Requirement: Reconnection
The system SHALL try to reconnect automatically for up to 60 seconds when the connection drops during a call.

#### Scenario: Brief drop
- **WHEN** the patient's network drops for 20 seconds
- **THEN** the call resumes without the patient taking any action

### Requirement: Doctor no-show
The system SHALL mark the consultation as missed by the doctor, and offer a free reschedule or a full refund, if the doctor does not join within 15 minutes of the start time.

#### Scenario: Doctor absent
- **WHEN** 15 minutes pass after the start time and the doctor has not joined
- **THEN** the patient is offered a reschedule or a refund

### Requirement: Consultation outcome
The system SHALL add the e-prescription and consultation notes issued by the doctor to the patient's medical records once the consultation ends.

#### Scenario: Prescription after call
- **WHEN** the doctor issues an e-prescription for a video consultation
- **THEN** it appears in the patient's prescriptions and the patient receives a notification
