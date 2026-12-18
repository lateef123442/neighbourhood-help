# Product workflow specification

## Account types and sign-up

A person creates one Neighbourhood Help account and chooses how they intend to use it:

- **Customer:** request nearby services, manage addresses, follow requests and confirm completed work.
- **Helper:** apply to offer services in a local coverage area. A helper selection does not grant job access; server-side approval and eligibility checks remain mandatory.

Account creation is deliberately short and guided. Customer onboarding explains location permission and shows the detected location before account creation completes. Email confirmation and password reset depend on working Supabase Auth email delivery.

## Customer request

The customer chooses an available service, describes the task, provides a service location and selects an ASAP or scheduled window. The app creates the request through an authenticated backend workflow. The app must not invent a helper, ETA, price or payment result. The backend owns request validation, matching, price negotiation, assignment and request-state transitions.

## Automatic matching

The server considers only helpers who have an active account, the helper role, an admin-approved helper profile, approved service and area, available status, fresh location, valid working-hours window and remaining capacity. Offer expiry and atomic acceptance are server-authoritative.

## Assignment, service and completion

The customer sees assigned helper details and request updates. Request-linked chat and foreground location are visible only to the customer and assigned helper. The customer-only completion code is created server-side and never displayed in helper screens. A job reaches completed state only after the helper marks the work ready and the customer confirms using the private code.

## Helper verification lifecycle

1. **Application details:** enter name, email, phone and WhatsApp number.
2. **Required identity image:** upload a clear image of the front of the NIN card/slip. The applicant does not type NIN digits.

3. **Optional supporting image:** upload one additional relevant document if available; it is not required.
4. **Skills and coverage:** select the services to provide, then type/select the neighbourhoods or towns where the helper is willing to work. Selected areas can be added or removed before submission. This is named work coverage, not a request for the helper’s current GPS location; set availability preference.
5. **Submit:** the applicant consents to secure storage and admin review.
6. **Private upload:** the server checks ownership, image format, size, file signature and checksum, then saves the image in the private evidence bucket. The images are marked pending for admin review.
7. **Admin image review:** an authorised admin opens temporary private links for the NIN-card front image and optional supporting image.
8. **One application decision:** the admin sees contact details, services, selected working neighbourhoods, availability preference and uploaded images, then approves or rejects the whole application. No separate image accept/reject or contact-confirmation step is required.
9. **Approval:** approval activates the helper profile, services and areas. The helper remains offline until choosing to go online.


A rejected application leaves the helper unavailable. If more information is requested, the applicant can submit replacement images and the admin can review the application again. Uploading images alone never grants job access.

## Recurrence and support

Recurring customer routines create ordinary service requests that pass through the same matching and safety rules. Support cases and messages are request-linked and role-restricted. Safety escalation, complaints and privacy requests must remain auditable.

## Payment and payout

Customer checkout uses server-side Paystack initialization and transaction verification. A request is marked paid only after trusted verification. The Paystack key must be confirmed as Test before a controlled test transaction. Refund automation, chargeback handling and helper transfers/payouts are not enabled merely because checkout endpoints exist.

## Non-functional requirements

Private identity and location data must be access-controlled, audited, encrypted and retained only as long as required. No client-supplied role, price, approval or payment state is trusted. An authorised admin role is required for real helper approval. Device QA, provider delivery, monitoring, backup/restore and security review are release gates.
