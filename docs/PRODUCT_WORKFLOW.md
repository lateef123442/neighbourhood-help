# Product workflow specification

## Customer request
Required: service category, neighbourhood, task description, customer contact and request intent.
Optional: task photos, access instructions, preferred date/window and recurrence schedule.
The request screen does not show provider bids, an estimated arrival time or an estimated price.

## Automatic matching
Eligible provider query:
- helper is approved and not suspended
- helper has verified phone and required identity/photo checks
- helper is enabled for requested service
- helper covers the customer's selected service area
- helper is currently available and has capacity
- helper meets any service-specific qualification policy

Ranking can consider proximity, accepted/completed-job ratio, customer feedback, cancellation rate and workload. Use configurable weights and avoid always assigning the same top-ranked helper. Offer the request to one eligible helper at a time. Use an assignment-offer expiry, retry/fallback and a clear no-helper-available state. Never show fake availability.

## Assignment and customer view
On acceptance, assign the helper transactionally and send the customer the helper's verified profile and contact/task details. Keep internal matching signals private. Do not display a made-up ETA or estimated price.

## Completion and payment
- Payment provider integration is required; do not store card credentials.
- Customer sees the final payable amount and authorises payment at the relevant confirmation point before the task begins.
- Once task work has started, issue a secure one-time completion code to the customer's account.
- The helper does not see the completion code before the customer provides it.
- Verify code server-side with task binding, expiry, maximum attempts, single use and replay protection.
- Only successful code verification can move the task into completed state and trigger payment release/payout logic.
- Use payment webhooks as the source of truth for settlement and payout status.

## Helper verification lifecycle
pending -> submitted -> under_review -> approved | rejected | needs_more_information.
An approved helper can later become suspended. Every change is audited. Profile photo should be checked against a live selfie; check identity and phone ownership; validate neighbourhood/service area; require qualifications where appropriate. Store only data required for the checks and define retention/deletion rules.

## Recurrence
A recurring schedule is a template. When due, it creates a normal service request and runs standard matching. If no helper is available, notify the customer and offer retry/reschedule; do not silently mark a service as fulfilled. Support pause, skip-next, edit and cancel.

## Support
Use a single support entry point linked to each task. Cases have status, category, assigned support agent, notes, attachments, audit history and escalation path. Support staff access must be role-based and logged.

## Non-functional requirements
- Server-side authorisation for every customer/helper/admin action.
- No user may access another user's private task details.
- Rate limits for auth, code validation and request creation.
- Idempotency for payment and request-creation endpoints.
- Atomic transitions for matching, completion and payment.
- Logs must not expose identity documents, secrets or completion codes.
- Clear dispute, refund, cancellation, and provider-failure policies before launch.
