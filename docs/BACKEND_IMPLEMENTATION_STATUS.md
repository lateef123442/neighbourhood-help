# Neighbourhood Help — backend implementation status

**Last audited:** 18 December 2026  
**Supabase project:** `czfkfufhpigdxgaooaua`  
**Production-readiness status:** **Not ready for public release.**

## Architecture

The Expo React Native app connects directly to Supabase using a client-safe publishable key and authenticated Supabase Edge Functions. The separate `backend/` Express/TypeScript API is not deployed and is not the live app backend.

The live database has 47 public application tables in the recorded schema inventory. A read-only RLS audit checked all 47: RLS is enabled on each. Privileged operations must continue to verify the caller and resource on the server before using service-role credentials. RLS is not forced on every table, so server-side access remains a sensitive trust boundary.

## Implemented live workflows

- Customer registration/sign-in, email confirmation callback and password reset UI; production email deliverability still needs SMTP verification.
- Customer catalogue, request creation/list/cancel, scheduling, request state, price negotiation, helper offer/acceptance, request-linked messaging and foreground location sharing.
- Helper application creation, image-only NIN-card submission, private evidence signed upload, human evidence accept/reject, manual phone/WhatsApp confirmation, availability, work feed and job progression.
- Customer routines, reviews, support cases/messages, privacy requests, notification preferences and in-app notification records.
- Paystack quote/checkout/verify endpoints and signed webhook verification logic. No end-to-end charge/settlement test has been confirmed.
- Browser operations portal source with role-gated operations, helper identity review, complaint handling, job monitoring and the short-lived private evidence preview.

## Helper identity and approval rules

New applicants do not type NIN digits. The required NIN-card image and optional supporting image are uploaded to private storage. An admin opens the temporary private image links and makes one audited approve/reject decision for the whole application. Legacy encrypted typed-NIN columns/functions remain for backward compatibility, but are not required by the new application flow.

The `helper-verification-evidence` storage bucket is private. Mobile uploads use authenticated signed URLs; upload finalization validates owner/application path, image MIME type, size, content signature and checksum, then marks the evidence `pending` for admin review.

The live image-only identity migration allows new helper submissions without typed NIN digits. The reviewer decision procedure requires an `identity_front` image to be present and not rejected. The admin then makes one audited approve/reject decision; an extra `identity_back` supporting image is optional. The matching functions then enforce approved helper state, manual identity approval, approved service/area, online presence, fresh location, schedule and capacity.

`neighbourhood-help-verification-review` was updated to version 8 and is active with JWT verification enabled. It exposes an application-scoped temporary signed evidence link for pending uploads and supports one audited application decision.

## Live operational status snapshot

- `helper_applications`: 0 rows at the time of the read-only audit.
- `verification_evidence`: 0 active rows at the time of the read-only audit.
- `user_roles`: two customer-role assignments; no `helper`, `verification_reviewer`, `operations_admin` or `support_agent` roles at the time of audit.
- The admin portal has no public registration and no staff roles are granted from the browser. A trusted owner must designate an account before human review/operations can start.

## Provider configuration and remaining blockers

| Area | Verified status | Still required |
|---|---|---|
| Supabase auth | Email/password code and redirect route exist; 10-character minimum. | Custom SMTP and successful confirmation/reset delivery test. |
| Google sign-in | Native code exists; Firebase build file is stored securely; Supabase provider is disabled and UI is hidden. | Configure Google Web/Android OAuth clients and Supabase Web Client ID/secret; enable only after testing. |
| Phone OTP/SMS | Endpoint/code paths exist. | Supabase phone provider/Twilio not configured. Phone ownership is not a separate helper-application step in the current flow. |
| Identity image review | Private image upload and temporary admin preview are implemented. | Run the real-account upload and approve/reject acceptance test. |
| Staff portal | Browser source includes role checks, private NIN/supporting-image viewer and one application approve/reject control. | Build validation, deploy to protected staff URL, assign named staff roles and test. |
| Push | Expo token registration and in-app notifications exist. | FCM v1/EAS Android credentials and APNs iOS credentials; delivery test. |
| Paystack | `PAYSTACK_SECRET_KEY` secret name exists in Supabase; version-8 payment function is active. | Confirm Test/Live mode without sharing the key, configure/verify webhook, run controlled Test-mode transaction. |
| Payouts/refunds | Provider record/ledger groundwork exists. | Transfer, refund, chargeback and reconciliation workflows are not active. Do not claim payouts/refunds work. |
| Maps/location | Native map and foreground location code exists. | Verify release map keys and permissions on real Android/iOS devices. Background tracking is not implemented. |
| Monitoring/release | GitHub CI tests/types/bundles and APK workflow exist. | Current-head APK verification, physical-device QA, crash/alerting and operational response. |

## Release boundary

Do not present the app as production-ready while no authorised reviewer exists, the staff portal is not deployed, email delivery is unverified, push/payment provider flows are untested and physical-device QA remains open. Never make identity images public, place a service-role key in the client, or describe the presence of a secret as proof that a provider integration is working.
