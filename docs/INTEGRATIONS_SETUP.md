# Provider integration setup — current release status

**Audit date:** 18 December 2026. These instructions describe the configuration that is verified now and what is still required. Do not treat code or a configured secret name as proof of a working provider.

## Supabase Auth email delivery

The mobile app uses Supabase email/password authentication, a 10-character minimum password, and the `neighbourhoodhelp://auth/callback` redirect. Email confirmation is required; auto-confirm is not enabled.

A custom SMTP provider is not configured in the connected Supabase project. Before public release, configure an appropriate production SMTP sender, set sender/from details, ensure the app callback URL is allowed, and test registration confirmation, expired link recovery, resend behaviour and password reset on a physical Android device. Do not turn on auto-confirm to work around delivery problems.

## Google sign-in

Native Android Google sign-in source is present. The refreshed Firebase Android configuration includes Android and Web OAuth client entries and the GitHub Actions `GOOGLE_SERVICES_JSON_BASE64` secret has been stored in the format expected by the APK workflow. The APK workflow restore step has succeeded on a recent run.

However, the connected Supabase project's Google Auth provider is currently disabled. Therefore the Google sign-in UI is deliberately hidden. Firebase file restoration alone does not enable Supabase OAuth.

To activate it:

1. Confirm the Web OAuth client and Android OAuth client in Google Cloud/Firebase, including the EAS/Play app signing SHA-1 fingerprints.
2. In Supabase Authentication → Providers → Google, add the Web Client ID and Web Client Secret and enable the provider.
3. Confirm the Supabase callback URI in Google Cloud exactly matches the callback shown by Supabase.
4. Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in the build environment and set `EXPO_PUBLIC_GOOGLE_AUTH_ENABLED=true` only after Supabase provider configuration is complete.
5. Build a new native APK and test new and existing Google accounts. Do not disable nonce verification.

Do not send or commit the OAuth client secret.

## Android push notifications

The app's local notification permission handling, Expo push-token registration and database notification/outbox flows are present. The GitHub APK workflow has a refreshed `google-services.json` source restored privately during build.

Actual Android FCM v1 delivery is not yet verified. The Firebase service-account private JSON must be uploaded to the appropriate Expo/EAS Android FCM v1 credential store as a protected credential. It must not be placed in the mobile app or repository. iOS push also requires APNs configuration. Rebuild and test a real notification after those provider credentials are in place. Until then, describe in-app notifications separately from external push delivery.

## Paystack checkout

The `neighbourhood-help-payments` Supabase Edge Function is active (version 8 at the last audit) with JWT verification enabled. The `PAYSTACK_SECRET_KEY` secret name is present in Supabase, but the key's Test-versus-Live mode has not been verified. No end-to-end payment was performed during this audit.

Before any charge:

1. Confirm in Paystack Dashboard that Supabase contains a **Test Secret Key**. Do not paste the key into chat or expose its value in logs.
2. Confirm the webhook URL is `https://czfkfufhpigdxgaooaua.supabase.co/functions/v1/neighbourhood-help-payments` and the `charge.success` event is subscribed.
3. Perform a controlled Test-mode transaction using a dedicated test request and supported test card.
4. Confirm the server validates the verified transaction reference, exact amount and currency, and idempotent settlement before the request becomes paid.

Only after successful testing should a trusted operator plan Live mode. This checkout integration does not activate automated refunds, chargebacks or helper payouts. No transfers/payout workflow has been verified.

## Phone OTP and SMS

Supabase phone OTP and Twilio/SMS delivery are not configured. Phone OTP is not part of the current helper-application review flow.

## Helper identity image review

Helper images upload directly to the private `helper-verification-evidence` bucket through authenticated signed uploads. The server validates the user/application path, image MIME type, byte size, image signature and checksum. After upload, the images are pending admin review. An authorised reviewer opens the NIN-card front image and optional additional image through short-lived private links, then approves or rejects the entire application in one audited decision. The NIN front image is required; the additional supporting image is optional.

## Operations staff portal

The browser portal source is in `admin-web/`. It uses only the Supabase URL and publishable key in the browser. It includes a role-gated helper review queue, temporary private previews for the NIN-card image and optional supporting image, and one final approve/reject decision for the application. Applicants do not type their NIN. The portal is not publicly deployed or operationally verified yet.

A trusted project owner must assign least-privilege staff roles before the queue can be used. See `ADMIN_ACCESS_SETUP.md`. Do not create a public registration or role-grant workflow.

## Configuration summary

| Integration | Verified now | Still required |
|---|---|---|
| Email/password | Auth flow and callback exist | Production SMTP and delivery tests |
| Google | Native Android config stored; Supabase provider disabled | Enable/configure Supabase OAuth; then test new build |
| Android push | Token registration source exists; Firebase build config restored | FCM v1 EAS service-account credential and delivery test |
| iOS push | Source exists | APNs credential and delivery test |
| Paystack | Secret name exists; payment Edge Function active | Verify Test mode, webhook and controlled Test transaction |
| Phone OTP | Not enabled | Supabase phone provider/Twilio configuration |
| Staff reviewer | Reviewer endpoints and portal source exist | Assign named staff role; deploy portal and test |
| Payouts/refunds | Ledger/record groundwork exists | Transfer/refund workflows, reconciliation and tests |

Never put provider secrets, a Supabase service-role key or a Firebase service-account private JSON in the mobile app, browser environment, Git or chat.
