# Spec Delta

## Purpose

Lets patients book, reschedule and cancel in-person and video appointments with any doctor in the hospital group, and reminds them before their visits.

## ADDED Requirements

### Requirement: Book appointment
The system SHALL let a patient book an available slot with a doctor, for the active profile, choosing in-person or video consultation.

#### Scenario: Successful booking
- **WHEN** a patient selects an available slot and confirms
- **THEN** the system reserves the slot in the hospital scheduling system and shows a confirmation with booking ID, doctor, branch, date and time

#### Scenario: Slot taken meanwhile
- **WHEN** the selected slot is booked by someone else before confirmation
- **THEN** the system tells the patient the slot is no longer available and shows the next available slots

### Requirement: Consultation fee at booking
The system SHALL show the consultation fee before confirmation. For video consultations, it SHALL require payment before the booking is confirmed.

#### Scenario: Video booking needs payment
- **WHEN** a patient confirms a video consultation slot
- **THEN** the system holds the slot for 10 minutes and confirms the booking only after the fee is paid

#### Scenario: Payment not completed
- **WHEN** payment for a held video slot does not complete within 10 minutes
- **THEN** the system releases the slot and does not create the booking

### Requirement: Upcoming and past appointments
The system SHALL list the active profile's appointments, grouped into upcoming and past, with their status: confirmed, checked-in, completed, cancelled or no-show.

#### Scenario: View upcoming
- **WHEN** a patient opens the appointments screen
- **THEN** upcoming appointments are listed in date order, soonest first

### Requirement: Reschedule appointment
The system SHALL let a patient reschedule a confirmed appointment to another available slot with the same doctor up to 2 hours before the appointment.

#### Scenario: Reschedule in time
- **WHEN** a patient picks a new slot more than 2 hours before the original appointment
- **THEN** the system moves the booking and releases the original slot

#### Scenario: Too late to reschedule
- **WHEN** a patient tries to reschedule less than 2 hours before the appointment
- **THEN** the system blocks the change and shows the branch phone number

### Requirement: Cancel appointment
The system SHALL let a patient cancel a confirmed appointment up to 2 hours before its start. A prepaid fee SHALL be refunded to the original payment method.

#### Scenario: Cancel a prepaid booking
- **WHEN** a patient cancels a prepaid appointment more than 2 hours ahead
- **THEN** the system cancels it, starts a full refund and shows the refund status

### Requirement: Appointment reminders
The system SHALL send push notification reminders 24 hours and 2 hours before each confirmed appointment.

#### Scenario: Reminder sent
- **WHEN** a confirmed appointment is 24 hours away
- **THEN** the patient receives a push notification with the doctor, branch and time
