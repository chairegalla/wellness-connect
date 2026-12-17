# pharmacy-orders Specification

## Purpose

Lets patients order medicines from the hospital group's pharmacy, including refills of hospital prescriptions, for branch pickup or home delivery, and track each order.

## Requirements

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

### Requirement: Delivery charges and minimum order
The system SHALL show each branch's delivery fee, free-delivery threshold and minimum order value for home delivery before checkout, and include the delivery fee in the order total.

#### Scenario: Below minimum order value
- **WHEN** a home-delivery cart is below the branch's minimum order value
- **THEN** checkout for delivery is blocked, the shortfall is shown, and branch pickup stays available

#### Scenario: Free delivery threshold met
- **WHEN** a home-delivery cart reaches the branch's free-delivery threshold
- **THEN** the delivery fee is shown as zero

### Requirement: Restricted medicines
The system SHALL offer branch pickup only for medicines that may not be delivered, such as Schedule X drugs and medicines that need cold storage the branch cannot deliver. At pickup, the patient SHALL present the original prescription where the law requires it.

#### Scenario: Restricted medicine in a delivery cart
- **WHEN** a cart with a restricted medicine is set to home delivery
- **THEN** the system explains which items cannot be delivered and offers pickup for the whole order, or splitting the restricted items into a pickup order

### Requirement: Out-of-stock substitution
The system SHALL let a pharmacist propose a substitute with the same composition and strength for an out-of-stock item. The substitute SHALL be used only if the patient approves it.

#### Scenario: Patient approves a substitute
- **WHEN** the patient approves a proposed substitute
- **THEN** the order is updated with the substitute, and any price difference is charged or refunded

#### Scenario: Patient declines or does not respond
- **WHEN** the patient declines a substitute, or does not respond within 24 hours
- **THEN** the item is removed from the order and any payment for it is refunded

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
