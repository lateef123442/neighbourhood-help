# Neighbourhood Help — product roadmap and delivery specification

**Last audited:** 18 December 2026  
**Current implementation:** hybrid Expo/React Native app plus Supabase Edge Functions and a separate browser staff portal.  
**Release status:** internal development only; not cleared for public distribution.

## Product promise

Neighbourhood Help connects customers who need everyday local services with suitable, approved helpers. Customers submit a request and follow its progress; the platform owns matching, assignment, support and safety rules. Helpers apply, pass manual identity review and then choose when to accept eligible jobs.

## Customer experience

- Email/password sign-in and guided two-step account creation.
- Two-step location onboarding with a permission explanation and detected-location confirmation.
- Service discovery from the live catalogue, request creation, scheduled/ASAP timing and saved/manual address support.
- Server-side matching, offer/assignment, price negotiation and locked agreed price.
- Request-linked private chat and optional foreground GPS sharing.
- Helper marks work ready; customer-only completion code and customer confirmation complete the request.
- Saved addresses, routines, reviews, support, notifications and privacy-request entry points.

## Helper experience

The live helper onboarding editor is a five-step wizard:

1. Contact details (legal name, email, phone and WhatsApp).
2. Identity (typed 11-digit NIN and required NIN-card/slip image; another document is optional).
3. Services the applicant can provide.
4. Work neighbourhoods and availability preference.
5. Application review, consent and submission.

The mobile app does not request a selfie, profile image or animal photo. This is an identity-review flow, not face matching. A applicant-submitted NIN digits are not collected; reviewer inspects the private NIN-card image after its scan. The image goes to private signed storage and remains quarantined until a private ClamAV worker reports it clean. An authorised reviewer can then view it via a short-lived link and accept/reject it. Approval requires the NIN-card image to have been accepted in the audited review flow, contact confirmation, and the required NIN image to be scan-clean and accepted. The optional supporting document is not part of the approval gate.

After approval, the helper profile/services/areas become approved and the helper is left offline until they choose to go online. The server continues to check service, area, phone, approval, fresh location, working-hours and capacity eligibility at matching time.

## Operations and administration

A separate `admin-web/` browser portal supports role-gated overview, jobs, payments/records, services/areas, users, complaints and helper review. The helper reviewer view includes typed-NIN reveal, manual contact confirmation, scan-cleared private document preview and evidence accept/reject decisions. The browser receives only the Supabase publishable key; role checks and private evidence access are performed by authenticated server endpoints.

The portal source is not yet deployed to a verified staff-only URL. The live project has no staff roles assigned. A trusted owner must designate the correct named account and least-privilege role before operational use.

## Payments and communications

- Paystack code supports checkout initialization, transaction verification and signed webhook processing. The Supabase secret exists, but its Test/Live mode has not been confirmed and no controlled transaction is verified.
- Refund automation and helper transfer/payout workflows are not active.
- In-app notification records/preferences exist; external push delivery needs FCM v1/EAS and APNs configuration.
- Custom SMTP is not configured for production verification/reset delivery.
- Supabase Google OAuth is disabled; Google sign-in UI remains hidden.
- Phone OTP/Twilio is not configured. Manual call/WhatsApp contact review is used for helper approval.

## Delivery priorities before download/public release

1. Deploy and health-check the private ClamAV scanner; verify clean, infected, retry and signature-refresh paths. Never bypass quarantine.
2. Designate an existing trusted, verified staff account and grant `verification_reviewer` or `operations_admin` as appropriate. Deploy the browser staff portal privately and test the whole helper review process.
3. Configure a real SMTP sender and test confirmation/reset links on Android.
4. Confirm the Paystack key is Test mode, configure the webhook and perform a controlled test transaction; keep Live mode off until that test passes.
5. Configure FCM v1/EAS and APNs if external push is part of the release scope.
6. Re-run mobile and portal CI on the exact final branch head; verify signed APK and launcher artifact.
7. Complete physical Android QA and customer/helper end-to-end tests for account, document upload, matching, messaging, completion and error recovery.
8. Improve dependency pinning and lockfile reproducibility; perform accessibility, crash, security and recovery reviews.

## Explicitly not production-ready

No claim should be made that the scanner is deployed, helpers can be reviewed by staff, Google OAuth/SMTP/push/Paystack are fully working, refunds/payouts are active, background tracking is available or the app is production-ready until each corresponding provider/operational/device gate has been verified. A successful TypeScript check or APK build alone is not a launch sign-off.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. The required image is private, quarantined until a malware scan passes, then opened through a short-lived reviewer link for a separate accept/reject decision. Contact confirmation is performed separately. No selfie or profile photo is required.
