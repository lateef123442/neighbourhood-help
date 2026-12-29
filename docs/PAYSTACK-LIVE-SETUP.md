# Paystack live payment setup

The mobile app uses Paystack hosted checkout. The customer is charged only after the helper marks the job ready and the customer confirms completion, then the app displays the server-verified payment result.

## Live webhook endpoint

Configure this URL in Paystack Dashboard → Developers → Webhooks for the **live** integration:

`https://czfkfufhpigdxgaooaua.supabase.co/functions/v1/neighbourhood-help-payments`

Subscribe to `charge.success`. The function independently verifies each transaction with Paystack and checks the saved amount, currency and reference before recording payment. Duplicate notifications are handled idempotently.

## Server secrets

The Supabase project already contains `PAYSTACK_SECRET_KEY` and `PAYSTACK_PUBLIC_KEY`. Keep the secret key in Supabase Edge Function secrets only. When generated in the Paystack live dashboard, add the separate live `PAYSTACK_WEBHOOK_SECRET` (`whsec_...`) to the same Supabase project. While the live API secret remains active, the endpoint temporarily accepts Paystack's legacy `X-Paystack-Signature` header during migration; the current `Paystack-Signature` header is verified with the webhook signing secret and a five-minute timestamp window.

The payments Edge Function has gateway JWT verification disabled only because Paystack cannot send a Supabase user JWT. The function still validates the customer's bearer token itself for all app actions; webhooks must pass Paystack signature verification. Do not remove those checks.

Never store Paystack secret keys in the Expo app, a public environment variable, or GitHub.
