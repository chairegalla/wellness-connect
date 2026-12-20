# appointment-booking Specification

## Purpose

Lets patients book, reschedule and cancel in-person and video appointments with any doctor in the hospital group, and reminds them before their visits.

## Requirements

### Requirement: Book appointment
The system SHALL let a patient book an available slot with a doctor, for the active profile, choosing in-person or video consultation.

#### Scenario: Successful booking
- **WHEN** a patient selects an available slot and confirms
- **THEN** the system reserves the slot in the hospital scheduling system and shows a confirmation with booking ID, doctor, branch, date and time

#### Scenario: Slot taken meanwhile
- **WHEN** the selected slot is booked by someone else before confirmation
- **THEN** the system tells the patient the slot is no longer available and shows the next available slots

### Requirement: Booking limits
The system SHALL allow each profile at most 5 upcoming appointments in total, and at most 1 upcoming appointment with the same doctor on the same day. A slot held for payment SHALL count as an upcoming appointment, and the same-day limit SHALL also apply when an appointment is moved. The limits are configurable.

#### Scenario: Upcoming limit reached
- **WHEN** a profile with 5 upcoming appointments tries to book another
- **THEN** the system rejects the booking, explains the limit and lists the upcoming appointments

#### Scenario: Same doctor, same day
- **WHEN** a profile already booked with a doctor tries to book a second slot with that doctor on the same day
- **THEN** the system rejects the booking and offers to reschedule the existing one

#### Scenario: Another time instead of an unpaid one
- **WHEN** a patient who holds a slot for payment, and has not started to pay, chooses another time with the same doctor on the same day
- **THEN** the system frees the first slot and holds or books the new one

### Requirement: Consultation fee at booking
The system SHALL show the consultation fee before confirmation. For video consultations, it SHALL require payment before the booking is confirmed. For in-person consultations, the patient SHALL be able to pay online at booking or pay at the branch on arrival.

#### Scenario: In-person, pay at branch
- **WHEN** a patient confirms an in-person slot and chooses "Pay at branch"
- **THEN** the booking is confirmed straight away and the fee is shown as due at the branch

#### Scenario: In-person, pay now
- **WHEN** a patient confirms an in-person slot and chooses "Pay now"
- **THEN** the system holds the slot for 10 minutes, the booking is confirmed once payment succeeds, and the appointment is treated as prepaid for cancellation refunds

#### Scenario: Video booking needs payment
- **WHEN** a patient confirms a video consultation slot
- **THEN** the system holds the slot for 10 minutes and confirms the booking only after the fee is paid

#### Scenario: Payment not completed
- **WHEN** payment for a held slot does not complete within 10 minutes
- **THEN** the system releases the slot and does not create the booking

### Requirement: Upcoming and past appointments
The system SHALL list the active profile's appointments, grouped into upcoming and past, with their status: confirmed, checked-in, completed, cancelled or no-show.

#### Scenario: View upcoming
- **WHEN** a patient opens the appointments screen
- **THEN** upcoming appointments are listed in date order, soonest first

### Requirement: Check-in status
The system SHALL show an appointment as checked-in when the branch records the patient's arrival in the hospital system. Where the hospital system provides a queue token, the app SHALL show it.

#### Scenario: Patient arrives at the branch
- **WHEN** the front desk checks the patient in for an appointment
- **THEN** the appointment shows as checked-in, with the queue token number if there is one

### Requirement: Patient no-show
The system SHALL mark an appointment as no-show when the hospital system records that the patient did not attend an in-person appointment, or when the patient has not joined a video consultation by the time its join window closes, 30 minutes after the start. A prepaid fee for a no-show SHALL NOT be refunded.

#### Scenario: Missed in-person visit
- **WHEN** the branch records an in-person appointment as not attended
- **THEN** the appointment shows as no-show, and the patient is offered a "Book again" action

#### Scenario: Missed video consultation
- **WHEN** the join window of a video consultation closes and the patient has not joined
- **THEN** the appointment is marked no-show, the fee is kept, and the patient is notified

### Requirement: Hospital-initiated changes
The system SHALL notify the patient by push notification and SMS when the hospital cancels or moves an appointment, for example because the doctor is unavailable.

#### Scenario: Hospital cancels
- **WHEN** the hospital cancels a confirmed appointment
- **THEN** the patient is notified with the reason, any prepaid fee is fully refunded, and the patient is offered slots with the same doctor or another doctor of the same specialty

#### Scenario: Hospital moves an appointment
- **WHEN** the hospital moves an appointment to a new time
- **THEN** the patient is notified of the new time and can accept it, or cancel with a full refund regardless of the 2-hour cutoff

### Requirement: Reschedule appointment
The system SHALL let a patient reschedule a confirmed appointment to another available slot with the same doctor up to 2 hours before the appointment. The consultation type SHALL stay the same. A prepaid appointment SHALL NOT move to a branch where the fee is different.

#### Scenario: Reschedule in time
- **WHEN** a patient picks a new slot more than 2 hours before the original appointment
- **THEN** the system moves the booking and releases the original slot

#### Scenario: Prepaid, other fee at the new branch
- **WHEN** a patient tries to move a prepaid appointment to a branch where the doctor's fee is different
- **THEN** the system keeps the appointment as it is and tells the patient to cancel it, with a full refund, and book again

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
