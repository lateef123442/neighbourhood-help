# Provider integration setup

This project uses Supabase as its account and application backend. The mobile app should not contain provider secret keys.

## 1. Paystack checkout and webhooks

The app already calls `neighbourhood-help-payments` to obtain an approved amount, create a checkout session, and verify a payment. The Edge Function checks the actual Paystack transaction amount and currency before it marks a request as paid. Paystack webhook signatures are verified server-side.

To activate real checkout:

1. In Paystack, use the **Test** environment first and copy its Secret Key (`sk_test_...`). Do not use a public key or put the secret in an Expo variable.
2. In Supabase Dashboard → Project → Edge Functions → Secrets, add `PAYSTACK_SECRET_KEY` with the Paystack test secret.
3. In Paystack Dashboard → Settings → API Keys & Webhooks, set the webhook URL to:
   `https://czfkfufhpigdxgaooaua.supabase.co/functions/v1/neighbourhood-help-payments`
4. Send the `charge.success` event to this URL. The function verifies the signed webhook and re-verifies the transaction before settlement.
5. Run a small test transaction and confirm the request changes to paid only after server verification. Switch to the live secret only after the test is successful.

Never put `PAYSTACK_SECRET_KEY` in `App.tsx`, `.env` values prefixed with `EXPO_PUBLIC_`, GitHub source files, or APK assets. Automated refunds and helper payouts are not activated by this checkout integration.

## 2. Android push notifications (Firebase FCM v1 + Expo)

The app already requests notification permission, obtains an Expo push token, registers it with `neighbourhood-help-push-tokens`, and removes it on sign-out. A database trigger already forwards new in-app notifications to the Expo Push Service. Android still needs Firebase's FCM v1 credentials.

1. Create a Firebase project and add an Android app using package ID `com.ahmedabdullateef.neighbourhoodhelp`.
2. Add the Android SHA-1 fingerprint from the EAS Android keystore. For a Play Store release, also add the Google Play **App signing key** SHA-1.
3. Download `google-services.json`. Keep it in the project root for a local build; this project ignores it from Git. The dynamic Expo config automatically adds it to `android.googleServicesFile` when the file exists. The Nitro Google Sign-In config plugin is deliberately not added to an Android-only build because the plugin requires an iOS URL scheme or both platform Firebase config files; Android receives the explicit Web Client ID at runtime. Expo's Android `googleServicesFile` config handles the FCM Gradle integration.
4. In Firebase Console → Project settings → Service accounts, generate a service-account private JSON key. Give the service account the Firebase Cloud Messaging API Admin role.
5. Upload that service-account JSON in Expo Dashboard → Project → Credentials → Android → FCM V1 service account key (or `eas credentials` for this EAS project). Do not commit the service-account JSON.
6. For the GitHub APK workflow, add a GitHub Actions secret named `GOOGLE_SERVICES_JSON_BASE64`, containing the base64-encoded contents of `google-services.json`. For example, locally run `base64 -w 0 google-services.json` and save its output as the secret. The workflow recreates the file only inside the build runner.
7. Rebuild and install a fresh APK, grant notification permission, then send a test notification from the Expo push notifications tool.

`google-services.json` contains app/project identifiers and is not the FCM private key. The FCM service-account JSON is private and must remain outside Git.

## 3. Android Google sign-in (Credential Manager → Supabase)

Google sign-in is implemented in the app using `react-native-nitro-google-signin`, which uses Android Credential Manager. It obtains a Google ID token with a fresh nonce and exchanges that token with Supabase Auth using `signInWithIdToken`. The native module is autolinked and receives the explicit Web Client ID at runtime. Android builds do not add the Nitro config plugin until its iOS configuration is available; the Android `google-services.json` is still attached using Expo's built-in Android config. This requires a native rebuild; Expo Go cannot load this native module.

1. In Google Cloud Console / Firebase, create a **Web OAuth client ID** and an **Android OAuth client ID** for package `com.ahmedabdullateef.neighbourhoodhelp` with the SHA-1 fingerprint from the EAS keystore. Add the Play app-signing SHA-1 before store release.
2. In Supabase Dashboard → Authentication → Providers → Google, enable Google and enter the Web Client ID and Web Client Secret. The authorized callback URI in Google must include Supabase's callback URL shown on that Supabase provider page (normally `https://czfkfufhpigdxgaooaua.supabase.co/auth/v1/callback`).
3. Add the Google Web Client ID as the build environment variable `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. It is a client identifier, not a secret. Add it as a GitHub Actions secret for this repository's APK workflow, and as an EAS environment variable for direct EAS builds.
4. Rebuild the APK; a Metro refresh or reinstalling the old APK is not enough. Test a new account and an existing Google account.

The Supabase Google provider remains disabled until the actual OAuth Web Client ID and Client Secret are installed in Supabase. Do not disable nonce validation to work around a configuration error.

## 4. Current environment requirements

| Provider | Code already present | External configuration still required |
|---|---|---|
| Paystack | Secure checkout initialization, server verification, signed webhook settlement | `PAYSTACK_SECRET_KEY` in Supabase; Paystack webhook URL |
| Android push | Permission handling, Expo token registration, database push trigger | Firebase `google-services.json`; FCM v1 service-account key uploaded to EAS |
| Google sign-in | Native Credential Manager flow and Supabase ID-token exchange | Google Web/Android OAuth clients; Supabase Google provider; build Web Client ID |

Use test credentials first. Never send service-account JSON or secret keys in ordinary chat or commit them to the repository.
