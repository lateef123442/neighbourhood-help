# Supabase backend — Neighbourhood Help

Project: `neighbourhood-help-backend` (London, `eu-west-2`, ref `czfkfufhpigdxgaooaua`). The Expo app uses the project's publishable key only. The service-role key remains in Supabase Edge Function secrets and is never bundled into the mobile app.

## Active Edge Functions

- `neighbourhood-help-api` — public GET-only health, service catalogue and neighbourhood-area reads.
- `neighbourhood-help-requests` (v4) — authenticated customer request creation, listing, cancellation and completion-code issuance. New requests are validated and created atomically/idempotently, then matching is attempted once. Customers can cancel while matching or assigned, before helper travel; active assignments/offers are closed transactionally. Only the customer can issue a six-digit completion code when a job is awaiting confirmation; the raw code is returned once to that customer and only its SHA-256 hash is stored.
- `neighbourhood-help-helper-applications` — authenticated GET/POST for the signed-in applicant. Requires an active, email-verified customer account and records service/area choices with audit/outbox events.
- `neighbourhood-help-helper-evidence` — authenticated prepare/finalize flow for private evidence. Creates a short-lived signed upload token, scopes the object key to the applicant/application/document kind, enforces MIME/size limits, verifies file signatures, calculates SHA-256 and records the upload as `quarantined`/`pending`. It never returns public file URLs or object keys to the applicant.
- `neighbourhood-help-verification-review` (v2) — reviewer-only queue, short-lived (120-second) private viewing links for scan-clean pending evidence, per-file accept/reject decisions and application decisions. The database checks reviewer/admin role at every privileged step.
- `neighbourhood-help-helper-jobs` (v2) — authenticated helper work/offer listing, accept/decline, availability, job-stage transitions and completion-code verification. It refuses live job access until the account is active, email verified, helper approved, identity/photo verified and phone verified.
- `neighbourhood-help-notifications` — authenticated notification feed, mark-one-read and mark-all-read operations. It returns only notification metadata and safe aggregate references for the signed-in user.
- `neighbourhood-help-customer-workflows` — authenticated customer workflow feed and actions for post-completion reviews, support case/message creation, recurring routine save/pause/cancel and notification preference updates. All writes are tied to the signed-in, active, email-verified customer and use server-side owner checks/RPCs.
- `neighbourhood-help-helper-phone-sync` — confirms that Supabase Auth has a non-null `phone_confirmed_at`, then syncs that exact number to the helper database gate after matching it with the submitted application. It cannot mark an unverified phone as verified.

Every Edge Function sets gateway JWT verification off only because it performs explicit Bearer-token verification via Supabase Auth `getUser`. Service-role operations remain inside Edge Function secrets. The database RPCs are revoked from `PUBLIC`, `anon` and `authenticated` and granted only to `service_role`.

## Applied database migrations

1. `20261212160123` — initial schema
2. `20261212160132` — seed services and areas
3. `20261212160509` — enable RLS
4. `20261212174410` — Supabase Auth identity bridge
5. `20261212175256` — atomic customer request creation
6. `20261212182355` — customer request listing and cancellation
7. `20261212183354` — atomic helper application submission
8. `20261212184148` — customer cancellation through the assigned-before-travel stage
9. `20261212184441` — secure helper reviewer queue and application decisions
10. `20261212190027` — matching, helper job stages, completion-code confirmation and evidence scan/review RPCs
11. `20261212190151` — 60-second completion-code reissue cooldown
12. `20261212190447` — hide the customer's exact address until offer acceptance
13. `20261212190528` — server-controlled helper availability with identity and phone-verification gate
14. `20261212191438` — enable pg_cron and user-scoped Realtime notifications
15. `20261212191613` — scheduled matching retry, offer expiry and outbox notification worker
16. `20261212192500` — sync Supabase Auth-confirmed helper phone into the marketplace gate
17. `20261212193000` — customer reviews, support cases/messages and recurring routine scheduling
18. `20261212193500` — support/review notifications and customer notification preference filtering

The SQL sources are committed under `supabase/migrations/`; the original Express backend migrations remain under `backend/migrations/`.

## Security and current mobile integration

- All 38 public tables have RLS enabled. No public read/write policies have been added to the identity evidence tables or the private Storage bucket.
- The Expo customer profile has a `Become a helper` flow. Helper application fields and three required images are submitted through the authenticated Supabase APIs.
- Evidence files are stored in the private `helper-verification-evidence` bucket (8 MiB max; JPEG, PNG, WebP, PDF allowed at the bucket). The app image picker currently uploads images only. Profile-photo size is additionally capped at 5 MiB by the server.
- The helper application screen shows uploaded/quarantined/clean/accepted/rejected state from the server. A file upload does not mean a security scan or identity check has passed.
- The app has a role-protected reviewer dashboard. It can load the live review queue, open only scan-clean pending files via a 120-second signed URL, record per-file decisions, and submit an application decision. A server-side constraint refuses approval unless profile photo, ID front and ID back are all scan-clean and accepted.
- The helper workspace uses live backend offers and assignments for authenticated users. It can accept/decline offers, toggle availability through a server RPC, progress jobs through allowed stages and submit the customer's completion code. Exact customer street address is not disclosed before offer acceptance.
- The customer can generate a six-digit completion code only after the helper marks the job `awaiting_confirmation`. The raw code is held only in app memory and returned to the customer once; the database stores only its hash, enforces a 60-second reissue cooldown, expires it after 10 minutes and limits verification attempts.
- Unauthenticated demo flows remain local-only and are marked as previews; they do not create real customer requests or real helper assignments.
- `pg_cron` runs `process_neighbourhood_help_operations(100)` every minute. The worker expires overdue offers, retries matching no more than once every five minutes (up to 15 offers per request within the first 24 hours), and turns supported transactional outbox events into per-user in-app notifications. A cron run has been verified successful.
- Only `public.notifications` is added to the `supabase_realtime` publication. Its SELECT RLS policy filters to `user_id = auth.uid()`. The Expo app fetches its notification history, marks notifications read through the authenticated API and receives new rows over a per-user Realtime subscription.

## Required before production launch — still not configured

1. **Malware scanning provider:** No antivirus provider is connected. Every uploaded file remains quarantined and cannot be opened by a reviewer until a real scanner calls the server-side scan-result workflow with a verified checksum. Do not mark files clean manually. Connect/approve a scanner provider and configure its authenticated callback before enabling evidence review.
2. **Phone OTP:** The app now has a phone-change OTP screen and a server sync endpoint. Supabase Auth phone sign-in remains disabled until a Twilio Verify service is configured (`sms_twilio_verify_account_sid`, `sms_twilio_verify_auth_token`, `sms_twilio_verify_message_service_sid`) and `external_phone_enabled` is enabled. Until then no helper can pass `verified_phone`, so matching/acceptance remains blocked.
3. **Reviewer account:** No user has yet been granted `verification_reviewer` or `operations_admin`; the reviewer dashboard will correctly deny normal customer accounts. Assign the role only to a named, trusted, verified staff account through an audited admin process.
4. **Email delivery:** Configure custom SMTP and test signup verification, resend and password recovery on a real device/mailbox.
5. **Matching operations:** The scheduled worker now expires offers every minute and retries eligible requests every five minutes, with an initial 15-offer cap per request. Queue monitoring, a staffed operations runbook and a production incident/dead-letter dashboard are still required. Offers currently expire after 15 minutes.
6. **Notifications:** Transactional outbox dispatch, in-app notification storage and per-user Realtime delivery are deployed. Push notification provider, SMS and email delivery channels are still not configured.
7. **Payments:** Payment provider, currency, service prices, marketplace fees, refunds, disputes and helper payouts are not connected or production-tested.
8. **Location and privacy:** Cross-device realtime GPS, location consent, retention and deletion jobs are not production-complete. The currently visible map/location previews must not be represented as live cross-device tracking.
9. **Operations and support:** Reviewer backend/mobile dashboard, customer support case/message APIs and in-app support notifications are deployed. No support-agent role is provisioned, so live support replies require a trusted support account/console. A proper agent operations console, account export/deletion, incident response and audit review procedures remain to be completed.
10. **End-to-end testing:** No verified customer, reviewer or helper account has yet been used for a successful production workflow test. The mobile CI checks run on GitHub, but this is not a substitute for device/network/payment/identity E2E testing.
11. **Recurring routines:** The per-minute routine generator is deployed. Verify a real schedule after a verified customer account is available. Routines create new matching requests, but do not pre-book or guarantee a helper.

## Explicit launch gate

Do not advertise the marketplace as live, allow unverified helpers to receive requests, or treat identity images as approved until malware scanning, phone OTP, reviewer account provisioning, email delivery and a controlled end-to-end test are complete. Database rows and Edge Functions are deployed, but the full service is not yet production-ready.
