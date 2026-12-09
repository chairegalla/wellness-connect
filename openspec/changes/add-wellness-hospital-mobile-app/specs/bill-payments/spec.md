# Spec Delta

## Purpose

Lets patients see their hospital bills, pay them securely in the app and keep receipts. Consultation and pharmacy payments go through the same checkout.

## ADDED Requirements

### Requirement: Outstanding bills
The system SHALL list the active profile's outstanding and paid bills from all branches. Each SHALL show the bill number, branch, date, itemized charges, insurance-covered amount and amount due.

#### Scenario: View bill
- **WHEN** a patient opens an outstanding bill
- **THEN** the system shows the itemized charges and the amount payable

### Requirement: Online payment
The system SHALL let patients pay bills, consultation fees and pharmacy orders through a hosted payment gateway checkout. The checkout supports cards, UPI, net banking and wallets. The app SHALL NOT store card details.

#### Scenario: Successful payment
- **WHEN** a patient completes payment at the gateway
- **THEN** the system marks the bill paid only after the server confirms with the gateway, and shows a receipt

#### Scenario: Failed payment
- **WHEN** the payment fails or is cancelled
- **THEN** the bill stays outstanding and the patient can retry

#### Scenario: Unclear payment result
- **WHEN** the app cannot tell whether a payment succeeded, for example because the connection dropped
- **THEN** the system shows "Payment processing" and settles the status from the gateway's confirmation. It SHALL NOT allow a duplicate payment for the same bill in the meantime.

### Requirement: Receipts
The system SHALL issue a downloadable PDF receipt for every successful payment.

#### Scenario: Download receipt
- **WHEN** a patient taps a paid bill
- **THEN** the system offers the receipt as a PDF

### Requirement: Refund status
The system SHALL show the status of refunds started for cancelled appointments or orders: initiated, processed or failed.

#### Scenario: Refund processed
- **WHEN** the gateway confirms a refund
- **THEN** the related payment shows "Refunded" with the refund date
