# Product workflow specification

## Account types and sign-up

A person creates one Neighbourhood Help account and chooses how they intend to use it:

- **Customer:** request nearby services, manage addresses, follow requests and confirm completed work.
- **Helper:** apply to offer services in a local coverage area. A helper selection does not grant job access; server-side approval and eligibility checks remain mandatory.

Account creation is deliberately short and guided. Customer onboarding explains location permission and shows the detected location before account creation completes. Email confirmation and password reset depend on working Supabase Auth email delivery.

## Customer request

The customer chooses an available service, describes the task, provides a service location and selects an ASAP or scheduled window. The app creates the request through an authenticated backend workflow. The app must not invent a helper, ETA, price or payment result. The backend owns request validation, matching, price negotiation, assignment and request-state transitions.

## Automatic matching

The server considers only helpers who have an active account, the helper role, approved helper profile, accepted identity checks, verified phone, approved service and area, available status, fresh location, valid working-hours window and remaining capacity. Offer expiry and atomic acceptance are server-authoritative.

## Assignment, service and completion

The customer sees assigned helper details and request updates. Request-linked chat and foreground location are visible only to the customer and assigned helper. The customer-only completion code is created server-side and never displayed in helper screens. A job reaches completed state only after the helper marks the work ready and the customer confirms using the private code.

## Helper verification lifecycle

1. **Contact:** full legal name, email, phone and WhatsApp number.
2. **Identity evidence:** upload a clear image of the front of the NIN card/slip. The applicant does not type NIN digits.
3. **Required NIN evidence:** upload a clear image of the NIN card or slip. The mobile UI does not request a selfie, profile photograph or animal photograph.
4. **Optional supporting evidence:** a second relevant document may be attached, but it is not required for the application.
5. **Skills and coverage:** select services and neighbourhoods; set availability preference.
6. **Consent and submit:** the applicant consents to secure identity storage and manual contact/review.
7. **Quarantine and scan:** evidence is stored in the private bucket, validated and held in quarantine until the private ClamAV scanner marks it clean. An upload is not approval.
8. **Human evidence review:** an authorised reviewer opens a temporary signed image link and records accept/reject. Only malware-scan-clean evidence can be opened or accepted.
9. **Manual image/contact review:** after the scan is clean, an authorised reviewer opens the private NIN-card image, records an accept/reject decision and calls or WhatsApps the applicant to confirm contact.
10. **Approval:** the server permits approval only when the NIN-card image is scan-clean and reviewer-accepted and contact is verified. The applicant never types their NIN. The optional supporting document is not a gate.
11. **Activation:** approval activates the helper role/profile, approved services and areas. The helper still chooses when to go online; matching checks all eligibility rules again.

Rejected evidence or a request for more information leaves the helper unavailable until the applicant supplies acceptable information and an authorised reviewer completes the checks. No application or uploaded image alone equals approval.

## Recurrence and support

Recurring customer routines create ordinary service requests that pass through the same matching and safety rules. Support cases and messages are request-linked and role-restricted. Safety escalation, complaints and privacy requests must remain auditable.

## Payment and payout

Customer checkout uses server-side Paystack initialization and transaction verification. A request is marked paid only after trusted verification. The Paystack key must be confirmed as Test before a controlled test transaction. Refund automation, chargeback handling and helper transfers/payouts are not enabled merely because checkout endpoints exist.

## Non-functional requirements

Private identity and location data must be access-controlled, audited, encrypted and retained only as long as required. No client-supplied role, price, approval or payment state is trusted. The scanner and reviewer role are prerequisites for real helper approval. Device QA, provider delivery, monitoring, backup/restore and security review are release gates.
