# Supabase backend — Neighbourhood Help

Project: `neighbourhood-help-backend` (London, `eu-west-2`, ref `czfkfufhpigdxgaooaua`). The Expo app uses the project's publishable key only. The service-role key remains in Supabase Edge Function secrets and is never bundled into the mobile app.

## Active Edge Functions

All functions below are deployed and `ACTIVE`. Gateway JWT verification is disabled only where the handler explicitly validates the Bearer token with Supabase Auth `getUser`; the SMS dispatcher instead requires its independent internal dispatch token. Service-role operations stay inside server-side function secrets.

- `neighbourhood-help-api` (v3) — public GET-only health, service catalogue and neighbourhood-area reads.
- `neighbourhood-help-requests` (v7) — authenticated customer request creation/listing/cancellation, completion-code issuance and payment-state reads. For the signed-in customer only, it returns an assigned helper name/phone only while an active assignment exists and the helper is approved, photo/identity checked, active and phone-verified. It never exposes a helper phone while the request is only matching/offered, or after the assignment ends. New requests default to `unpaid`; legacy rows retain `not_required`. Matching is server-gated until a verified payment is captured.
- `neighbourhood-help-helper-applications` (v2) — authenticated helper application submission and status reads.
- `neighbourhood-help-helper-evidence` (v4) — private evidence prepare/finalize flow with scoped keys, MIME/size/signature checks, SHA-256 and quarantine. No public file URLs or object keys are returned.
- `neighbourhood-help-verification-review` (v3) — reviewer-only queue, 120-second private links for scan-clean pending evidence and per-file/application decisions. Approval requires all three required evidence types to be scan-clean and accepted.
- `neighbourhood-help-helper-jobs` (v3) — authenticated helper work/offer listing, accept/decline, availability, job-stage transitions and completion-code verification. It enforces account, application, photo/identity and verified-phone gates.
- `neighbourhood-help-notifications` (v2) — authenticated per-user notification feed and mark-read operations.
- `neighbourhood-help-helper-phone-sync` (v2) — syncs only a phone number confirmed by Supabase Auth and matching the helper application.
- `neighbourhood-help-customer-workflows` (v3) — authenticated customer reviews, support cases/messages, recurring routines and in-app/SMS notification preferences. SMS flags are explicit user opt-ins and default to `false`.
- `neighbourhood-help-privacy` (v2) — authenticated privacy request history, one-time account data export and reviewed account-deletion requests. Exports exclude passwords, payment secrets, actual identity images and private object paths. Deletion requests are not immediate hard deletes.
- `neighbourhood-help-payments` (v4) — authenticated price quote/preview, Paystack checkout initialization and transaction verification, plus signed `charge.success` webhook validation. Amount/currency are read from protected server pricing; the phone cannot choose either. A database request lock, a unique partial index (one active Paystack checkout per request), a saved service-price snapshot and a 45-second initialization lease serialize duplicate taps. When initialization is ambiguous or Paystack reports a duplicate reference, the endpoint verifies the original reference before changing state or allowing a new checkout; it never blindly starts a second reference. Webhook and app verification settle through the same idempotent database RPC.
- `neighbourhood-help-sms-dispatch` (v2) — private batch worker for opted-in transactional SMS. It requires `x-sms-dispatch-token`, rechecks the recipient's active account, current consent and verified phone at send time, and uses generic messages without addresses or request details. It fails closed when Twilio secrets are absent.

## Applied database migrations

The live project currently records 35 applied migrations:

1. `20261212160123` — `0001_initial_schema`
2. `20261212160132` — `0002_seed_catalogue`
3. `20261212160509` — `0003_enable_row_level_security`
4. `20261212174410` — `0004_supabase_auth_identity_bridge`
5. `20261212175256` — `0005_atomic_customer_request_creation`
6. `20261212182355` — `0006_customer_request_listing_and_cancellation`
7. `20261212183354` — `0007_atomic_helper_application_submission`
8. `20261212184148` — `0008_customer_cancellation_before_helper_travel`
9. `20261212184441` — `0009_secure_helper_application_review_workflow`
10. `20261212190027` — `0010_matching_jobs_completion_and_evidence_review`
11. `20261212190151` — `0011_completion_code_reissue_cooldown`
12. `20261212190447` — `0012_hide_customer_address_until_assignment`
13. `20261212190528` — `0013_verified_helper_availability`
14. `20261212191438` — `0014_enable_scheduler_and_private_notifications`
15. `20261212191613` — `0015_scheduled_matching_and_notification_dispatch`
16. `20261212192536` — `0016_verified_helper_phone_sync`
17. `20261212193332` — `0017_customer_reviews_support_and_routines`
18. `20261212193532` — `0018_support_review_notifications_and_preferences`
19. `20261212194713` — `0019_customer_privacy_requests`
20. `20261212212541` — `0020_paystack_payments_and_matching_gate`
21. `20261212213154` — `0021_sms_consent_and_delivery_outbox`
22. `20261212213252` — `0022_claim_sms_delivery_outbox`
23. `20261212214535` — `0023_paystack_checkout_lock_and_quote_snapshot`


24. `20261212221735` — `admin_services_quotes_support_settings`
25. `20261212222239` — `request_scoped_quote_price_lock`
26. `20261213005058` — `gps_nearby_matching_and_post_completion_payments`
27. `20261213090042` — `customer_helper_price_negotiation_20261213020000`
28. `20261213090500` — `restrict_customer_request_rpc_to_server_20261213020500`
29. `20261213091231` — `request_helper_private_chat_20261213021000`
30. `20261213091358` — `request_chat_participant_realtime_policy_20261213021200`
31. `20261213091838` — `request_chat_price_events_20261213021400`
32. `20261213094502` — `20261213022000_secure_live_location_sharing`
33. `20261213095149` — `20261213022500_expo_push_notifications`
34. `20261213095705` — `20261213023000_persist_helper_working_hours`
35. `20261213100225` — `20261213023500_helper_presence_heartbeat`

The initial-schema, catalogue-seed and baseline-RLS sources are also mirrored from `backend/migrations/` into `supabase/migrations/` at their recorded timestamps. The request-listing/cancellation migration `20261212182355` is present in the live Supabase history but its original SQL file has not yet been recovered; it is intentionally not fabricated here. All other recorded migration sources are checked into `supabase/migrations/` with names matching their applied version timestamps. Do not use `supabase db reset` or rely on a fresh-project replay until the missing `0006` source has been recovered and reviewed. The original backend copies remain under `backend/migrations/`.

## Security and current mobile integration

- All 47 public tables have RLS enabled (verified against the live project). No public read/write policies have been added to the identity evidence tables or the private Storage bucket.
- The Expo customer profile has a `Become a helper` flow. Helper application fields and three required images are submitted through the authenticated Supabase APIs.
- Evidence files are stored in the private `helper-verification-evidence` bucket (8 MiB max; JPEG, PNG, WebP, PDF allowed at the bucket). The app image picker currently uploads images only. Profile-photo size is additionally capped at 5 MiB by the server.
- The helper application screen shows uploaded/quarantined/clean/accepted/rejected state from the server. A file upload does not mean a security scan or identity check has passed.
- The app has a role-protected reviewer dashboard. It can load the live review queue, open only scan-clean pending files via a 120-second signed URL, record per-file decisions, and submit an application decision. A server-side constraint refuses approval unless profile photo, ID front and ID back are all scan-clean and accepted.
- The helper workspace uses live backend offers and assignments for authenticated users. It can accept/decline offers, toggle availability through a server RPC, progress jobs through allowed stages and submit the customer's completion code. Exact customer street address is not disclosed before offer acceptance.
- The customer can generate a six-digit completion code only after the helper marks the job `awaiting_confirmation`. For an accepted, active assignment, the request page also offers a native call button; the server returns the helper phone only after re-checking assignment state, helper approval and verified phone. The raw code is held only in app memory and returned to the customer once; the database stores only its hash, enforces a 60-second reissue cooldown, expires it after 10 minutes and limits verification attempts.
- Unauthenticated demo flows remain local-only and are marked as previews; they do not create real customer requests or real helper assignments.
- `pg_cron` runs `process_neighbourhood_help_operations(100)` every minute. The worker expires overdue offers, retries matching no more than once every five minutes (up to 15 offers per request within the first 24 hours), and turns supported transactional outbox events into per-user in-app notifications. A cron run has been verified successful. A separate SMS outbox is created only after explicit consent and verified-phone checks; the SMS dispatch worker is deployed but deliberately not scheduled until Twilio credentials are valid.
- Only `public.notifications` is added to the `supabase_realtime` publication. Its SELECT RLS policy filters to `user_id = auth.uid()`. The Expo app fetches its notification history, marks notifications read through the authenticated API and receives new rows over a per-user Realtime subscription.
- The customer payment screen fetches the amount from server-side pricing and requires a second, explicit confirmation before opening Paystack. It can resume the existing authorization URL and verify the same payment reference when returning to the app. A paid request shows a receipt reference and will not offer a second charge. This has passed TypeScript and Android/iOS bundle CI but has not yet had a real provider-backed transaction test.

## Required before production launch — still not configured

1. **Malware scanning provider:** No antivirus provider is connected. Every uploaded file remains quarantined and cannot be opened by a reviewer until a real scanner calls the server-side scan-result workflow with a verified checksum. Do not mark files clean manually. Connect/approve a scanner provider and configure its authenticated callback before enabling evidence review.
2. **Phone OTP and SMS:** Supabase Auth phone sign-in remains disabled until a valid Twilio Verify configuration is installed and `external_phone_enabled` is enabled. The connected Twilio account currently returns authentication error `20003` (invalid username). The SMS preferences, private outbox, claim RPC, and dispatcher are deployed, but `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_MESSAGING_SERVICE_SID` are not configured; no SMS cron is scheduled and no messages have been sent. Install valid credentials through Supabase secrets, test with an approved number, configure Phone OTP, then schedule the dispatcher. Until then helpers cannot pass `verified_phone`.
3. **Reviewer account:** No user has yet been granted `verification_reviewer` or `operations_admin`; the reviewer dashboard will correctly deny normal customer accounts. Assign the role only to a named, trusted, verified staff account through an audited admin process.
4. **Email delivery:** Configure custom SMTP and test signup verification, resend and password recovery on a real device/mailbox.
5. **Matching operations:** The scheduled worker now expires offers every minute and retries eligible requests every five minutes, with an initial 15-offer cap per request. Queue monitoring, a staffed operations runbook and a production incident/dead-letter dashboard are still required. Offers currently expire after 15 minutes.
6. **Notifications:** Transactional outbox dispatch, in-app notification storage and per-user Realtime delivery are deployed. SMS opt-in switches default off and the dispatcher fails closed until Twilio credentials are configured. Push provider and email delivery are not configured.
7. **Payments:** Paystack checkout, a server price-preview endpoint, server-side amount/currency validation, webhook HMAC validation, independent provider verification, one-active-checkout-per-request uniqueness, price snapshot, 45-second checkout lease and duplicate-reference reconciliation are deployed. `PAYSTACK_SECRET_KEY` is not configured and the protected `service_pricing` table currently has zero rows. No currency, service prices, marketplace fees or helper payout terms have been approved. The webhook URL to configure in Paystack is `https://czfkfufhpigdxgaooaua.supabase.co/functions/v1/neighbourhood-help-payments` for `charge.success`. No payment has been charged or end-to-end tested. Refunds are queued for review only; automatic provider refunds/disputes and helper payouts are not production-complete.

   **Recommended catalogue approach:** fixed, visible totals for standardized services; for variable work such as repairs, moving or shopping, show “quote required”, let operations provide an itemized quote, and require the customer to approve that exact quote before Paystack checkout. The current `service_pricing` table implements fixed prices only; the quote-approval workflow still needs to be built before those variable services are charged.
8. **Location and privacy:** Cross-device realtime GPS, location consent, retention and deletion jobs are not production-complete. The currently visible map/location previews must not be represented as live cross-device tracking.
9. **Operations and support:** Reviewer backend/mobile dashboard, customer support case/message APIs and in-app support notifications are deployed. No reviewer or support-agent role is provisioned, so live reviews and support replies require trusted staff accounts and a staff console. Customer privacy export and reviewed deletion-request APIs are deployed. Customer-to-assigned-helper calls are supported using the handset dialler; a public support-call number/callback service is not configured. Scanner hosting, a support-agent console, incident response and audit review procedures remain incomplete.
10. **End-to-end testing:** No verified customer, reviewer or helper account has yet been used for a successful production workflow test. The mobile CI checks run on GitHub, but this is not a substitute for device/network/payment/identity E2E testing.
11. **Recurring routines:** The per-minute routine generator is deployed. Verify a real schedule after a verified customer account is available. Routines create new matching requests, but do not pre-book or guarantee a helper.

## Explicit launch gate

Do not advertise the marketplace as live, allow unverified helpers to receive requests, or treat identity images as approved until malware scanning, phone OTP, reviewer account provisioning, email delivery and a controlled end-to-end test are complete. Do not enable live checkout until the Paystack secret, webhook, approved service prices and currency are installed and verified. Do not schedule SMS dispatch until valid Twilio credentials are installed and an approved test number succeeds. Database rows and Edge Functions are deployed, but the full service is not yet production-ready.


## Helper NIN and biometric verification (Smile ID V3)

New helper applications use an 11-digit NIN entry and Smile ID Biometric KYC (`NG` / `NIN_V2`) with a live selfie and liveness check. The mobile SDK receives a short-lived V3 token only. The long-lived Smile ID API key is kept in Supabase Edge Function secrets. The full NIN is not written to Supabase or local application storage; only a verification attempt reference, consent timestamp/version, provider job reference, status and limited result code are stored.

### Required provider setup

1. Complete Smile ID business/account KYC and fund the wallet in **both Sandbox and Production**. Smile ID currently restricts Nigeria NIN/BVN access until these prerequisites are complete.
2. Ask Smile ID to enable the **Biometric KYC** product and the Nigeria **NIN_V2** ID type for your Partner ID. A token alone does not activate the product or ID type.
3. In the Smile ID dashboard, add this callback URL under Developer → Security Settings → Callback URLs for the matching environment:
   `https://czfkfufhpigdxgaooaua.supabase.co/functions/v1/neighbourhood-help-nin-verification/webhook`
4. Set these secrets in the Supabase project (never in `app.json`, Expo public variables, or the mobile bundle):

   ```sh
   supabase secrets set --project-ref czfkfufhpigdxgaooaua \
     SMILE_ID_PARTNER_ID="YOUR_PARTNER_ID" \
     SMILE_ID_API_KEY="YOUR_API_KEY" \
     SMILE_ID_ENV="sandbox"
   ```

   Change `SMILE_ID_ENV` to `production` only after Smile ID has activated production access and the production callback URL is allowlisted.
5. Apply the new `20261215145000_helper_nin_biometric_verification.sql` migration, then deploy `neighbourhood-help-helper-applications` and `neighbourhood-help-nin-verification` Edge Functions. The NIN webhook route uses its own HMAC signature and timestamp checks, so the function is configured with `verify_jwt = false`; user-facing actions still validate the Supabase bearer token in the handler.
6. Run a sandbox test with Smile ID-provided test data before enabling live helper applications. The SDK's `onResult` is only a submission acknowledgement; the signed webhook verdict is the source of truth for helper approval.

The webhook signature is checked using `Response-Timestamp + Partner ID + sid_request`, HMAC-SHA256 with the API key used for the job, and a five-minute timestamp window. Verification attempts are idempotent by attempt/job reference. Old document-based approvals remain supported for previously submitted applications; new applications can be approved through either the legacy accepted evidence route or a verified NIN/selfie result.
