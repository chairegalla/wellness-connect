# bill-payments Specification

## Purpose

Lets patients see their hospital bills, pay them securely in the app and keep receipts. Consultation and pharmacy payments go through the same checkout.

## Requirements

### Requirement: Outstanding bills
The system SHALL list the active profile's outstanding and paid bills from all branches. Each SHALL show the bill number, branch, date, itemized charges, insurance-covered amount and amount due.

#### Scenario: View bill
- **WHEN** a patient opens an outstanding bill
- **THEN** the system shows the itemized charges and the amount payable

### Requirement: Partial payment
The system SHALL let a patient pay part of an outstanding bill. The amount SHALL be at least the configured minimum and at most the amount due.

#### Scenario: Pay part of a bill
- **WHEN** a patient pays part of an outstanding bill
- **THEN** the bill stays outstanding with the reduced amount due, and the payment appears in its payment history with a receipt

### Requirement: Inpatient advance deposits
The system SHALL show advance deposit requests that a branch raises for an admitted profile, and let the patient pay them in the app.

#### Scenario: Deposit requested
- **WHEN** a branch raises an advance deposit request for an admitted patient
- **THEN** the account holder is notified, and the request shows the amount, the admission and the branch, with a "Pay" action

#### Scenario: Deposit adjusted on final bill
- **WHEN** the final bill for an admission is issued
- **THEN** the bill shows the deposits paid and deducts them from the amount due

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
The system SHALL issue a downloadable PDF receipt for every successful payment. Where a payment includes taxable items, such as pharmacy goods, the system SHALL instead issue a GST tax invoice showing the hospital's GSTIN, the tax rate and amount for each item, and the total tax.

#### Scenario: Download receipt
- **WHEN** a patient taps a paid bill
- **THEN** the system offers the receipt as a PDF

#### Scenario: Tax invoice for a pharmacy order
- **WHEN** a patient pays for a pharmacy order
- **THEN** the PDF issued is a GST tax invoice with the tax breakup for each item

### Requirement: Refund status
The system SHALL show the status of refunds started for cancelled appointments or orders: initiated, processed or failed.

#### Scenario: Refund processed
- **WHEN** the gateway confirms a refund
- **THEN** the related payment shows "Refunded" with the refund date
