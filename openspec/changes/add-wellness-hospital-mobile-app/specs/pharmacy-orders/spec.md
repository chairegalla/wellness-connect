# Spec Delta

## Purpose

Lets patients order medicines from the hospital group's pharmacy, including refills of hospital prescriptions, for branch pickup or home delivery, and track each order.

## ADDED Requirements

### Requirement: Medicine catalog search
The system SHALL let patients search the pharmacy catalog by brand or generic name. Results SHALL show the strength, pack size, price, stock availability and whether a prescription is required.

#### Scenario: Search a medicine
- **WHEN** a patient searches "paracetamol"
- **THEN** matching products are listed with price, stock and whether a prescription is required

### Requirement: Order from prescription
The system SHALL let patients add the medicines from a hospital prescription to the cart in one action, with quantities filled in from the prescribed duration.

#### Scenario: Refill prescription
- **WHEN** a patient taps "Order from pharmacy" on a prescription
- **THEN** the cart contains the prescribed medicines in the calculated quantities, and the patient can edit the quantities

### Requirement: Prescription-only medicines
The system SHALL require a valid prescription for any prescription-only medicine in an order. The prescription can be a hospital prescription or an uploaded image. A pharmacist SHALL verify it before dispatch.

#### Scenario: Missing prescription
- **WHEN** the cart has a prescription-only medicine and no prescription is attached
- **THEN** checkout is blocked until a prescription is selected or uploaded

#### Scenario: Pharmacist rejects
- **WHEN** a pharmacist rejects the uploaded prescription
- **THEN** the order is put on hold, the patient is notified with the reason, and any payment for rejected items is refunded

### Requirement: Fulfilment option
The system SHALL let patients choose pickup at a branch pharmacy or home delivery to a saved address within a branch's delivery area.

#### Scenario: Address outside delivery area
- **WHEN** a patient picks home delivery to an address outside every branch's delivery area
- **THEN** the system offers branch pickup only

### Requirement: Order tracking
The system SHALL show the order status (placed, verified, packed, ready for pickup or out for delivery, delivered, cancelled) and notify the patient whenever it changes.

#### Scenario: Ready for pickup
- **WHEN** the pharmacy marks a pickup order ready
- **THEN** the patient receives a notification with the branch and a pickup code

### Requirement: Order cancellation
The system SHALL let patients cancel an order before it is packed, with a full refund of any payment.

#### Scenario: Cancel after packing
- **WHEN** a patient tries to cancel an order that has been packed
- **THEN** the system refuses and shows the pharmacy phone number
