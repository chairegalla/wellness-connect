# app-platform Specification

## Purpose

Covers the app-wide behavior that every feature relies on: the home screen, emergency access, notifications, app updates and feature availability, accessibility and languages, error and offline handling, and help and support.

## Requirements

### Requirement: Home screen
The system SHALL show a home screen for the active profile with: the next upcoming appointment, the total amount due on outstanding bills, reports that became ready since the last visit, today's dose reminders, open pharmacy orders, and quick actions for booking an appointment, ordering medicines and viewing records.

#### Scenario: Home after sign-in
- **WHEN** a signed-in patient opens the app
- **THEN** the home screen shows those summaries for the active profile, and each one opens the matching feature screen

#### Scenario: Nothing to show
- **WHEN** a profile has no upcoming appointments, bills, new reports, doses or open orders
- **THEN** the home screen shows the quick actions and no empty summary cards

### Requirement: Emergency access
The system SHALL show an emergency call action, reachable in one tap from the home screen and the sign-in screen, that dials the hospital group's emergency and ambulance number. It SHALL work without sign-in and without a network connection to the backend.

#### Scenario: Emergency call when signed out
- **WHEN** a user taps the emergency action on the sign-in screen
- **THEN** the device's phone dialer opens with the emergency number filled in

#### Scenario: Emergency call when the backend is unreachable
- **WHEN** the backend cannot be reached and the user taps the emergency action
- **THEN** the dialer still opens with the emergency number, which is bundled in the app

### Requirement: Notification inbox
The system SHALL keep an in-app inbox of the notifications sent to the account for the last 90 days, with an unread count, whether or not the push notification was delivered. Inbox entries SHALL open the related screen.

#### Scenario: Missed push notification
- **WHEN** a push notification was not delivered, for example because notifications were turned off on the device
- **THEN** the notification still appears in the inbox and counts as unread

#### Scenario: Open from inbox
- **WHEN** a patient taps an inbox entry about a ready report
- **THEN** the app switches to the profile the report belongs to and opens the report

### Requirement: Notification preferences
The system SHALL let a patient turn push notifications on or off for each category: appointments, reports, payments and refunds, pharmacy orders, insurance, and promotions. Promotions SHALL be off until the patient turns them on. Account security messages, such as OTPs and sign-in alerts, SHALL NOT be turned off.

#### Scenario: Turn off a category
- **WHEN** a patient turns off pharmacy order notifications
- **THEN** no push notifications are sent for order updates, while the updates still appear in the inbox

### Requirement: Minimum app version
The system SHALL block use of app versions older than the minimum supported version set on the backend, and ask the user to update from the app store. It SHALL suggest, without forcing, an update when a newer recommended version exists.

#### Scenario: Unsupported version
- **WHEN** a user opens an app version older than the minimum supported version
- **THEN** the app shows an update screen with a link to the store and the emergency call action, and no other screens

#### Scenario: Recommended update
- **WHEN** a newer recommended version exists and the user's version is still supported
- **THEN** the app shows a dismissible update suggestion

### Requirement: Maintenance mode
The system SHALL show a maintenance message, with the expected end time when known, while the backend is in planned maintenance.

#### Scenario: Planned maintenance
- **WHEN** a user opens the app during planned maintenance
- **THEN** the app shows the maintenance message, the expected end time and the emergency call action

### Requirement: Feature availability
The system SHALL hide a feature in the app when the backend turns it off, without a new app release. During the pilot, the system SHALL show doctors, slots and services only for branches on the pilot list.

#### Scenario: Feature turned off
- **WHEN** the backend turns off video consultations
- **THEN** the app hides video consultation options and existing video appointments show the branch phone number instead of the "Join" action

#### Scenario: Branch not in pilot
- **WHEN** a branch is not on the pilot list
- **THEN** its doctors and slots do not appear in search or booking

### Requirement: Accessibility
The system SHALL meet WCAG 2.1 level AA for mobile. Every control SHALL have a screen-reader label, text SHALL scale with the device font size up to 200% without loss of content, text contrast SHALL be at least 4.5:1, and touch targets SHALL be at least 44 by 44 points.

#### Scenario: Screen reader
- **WHEN** a user navigates the booking flow with VoiceOver or TalkBack
- **THEN** every control and status is announced with a meaningful label, and the booking can be completed

#### Scenario: Large text
- **WHEN** the device font size is set to 200%
- **THEN** all text remains readable, with no truncated or overlapping content

### Requirement: App language
The system SHALL show the app in English at launch, and in any additional language the hospital group adds. It SHALL follow the device language when it is supported, and let the user choose a language in settings. Clinical documents from the hospital, such as reports and prescriptions, SHALL be shown as issued.

#### Scenario: Change language
- **WHEN** a user chooses a supported language in settings
- **THEN** all app screens and notifications switch to that language

### Requirement: Error and offline states
The system SHALL tell the user clearly when the device is offline or a hospital system is unavailable, keep working features usable, and never show a blank screen or a raw error.

#### Scenario: Device offline
- **WHEN** the device loses its connection
- **THEN** the app shows an offline banner, keeps showing data already loaded in the current session, disables actions that need the network, and dose reminders keep working

#### Scenario: Hospital system unavailable
- **WHEN** the hospital system behind a feature, such as records, is unavailable
- **THEN** that feature shows that the information is temporarily unavailable with a retry action, and other features keep working

### Requirement: Help and support
The system SHALL offer a help section with frequently asked questions, each branch's phone number, a way to send feedback or report a problem, and the contact details of the hospital group's grievance officer.

#### Scenario: Report a problem
- **WHEN** a patient submits a problem report from the help section
- **THEN** the system records it with the app version and device model, without any health data, and shows a reference number

#### Scenario: Grievance contact
- **WHEN** a patient opens the privacy section of help
- **THEN** the grievance officer's name, email address and the response time are shown
