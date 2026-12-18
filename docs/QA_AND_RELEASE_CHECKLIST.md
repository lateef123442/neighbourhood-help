# Neighbourhood Help — QA and release checklist

**Audit date:** 18 December 2026  
**Release gate:** **Blocked — do not distribute as a release candidate yet.**

## 1. Automated checks

- [x] Mobile Node domain tests passed on commit `901627d25e7b1a0e3fd45fc795cd41b691a624c9`.
- [x] React Native TypeScript check passed on that commit.
- [x] Expo Android JavaScript export passed on that commit.
- [x] Expo iOS JavaScript export passed on that commit.
- [ ] Re-run and confirm those checks on the final branch HEAD after all later reviewer/admin/backend changes.
- [ ] Operations portal `npm run build` passes on the latest evidence-review changes.
- [ ] Latest Android APK build succeeds, verifies the signed APK and publishes an artifact for the exact final HEAD.
- [ ] Run the backend package CI if its source changes; note that the separate Express API is not deployed and is not the mobile app's current backend.
- [ ] Scanner image CI runs against the final scanner source; this checks the image but does not deploy the worker.

## 2. Customer entry journey

- [ ] Fresh install opens the intended welcome/sign-in screen; no demo data is shown as a real account.
- [ ] Sign-in validates email/password and shows a useful error for wrong credentials.
- [ ] Customer signup: choose Customer, enter name/phone, enter email/password and proceed through location permission and final summary.
- [ ] Helper signup: choose Helper, complete account creation and confirm email; return to the app in Helper mode.
- [ ] Email confirmation link opens the app and restores the correct authenticated session.
- [ ] Password reset email is delivered, opens the app and allows a new password.
- [ ] Sign-out and sign-in restore the correct account and workspace.
- [ ] With Supabase Google OAuth disabled, no Google sign-in button is shown.

## 3. Customer service journey

- [ ] Browse active services and available neighbourhoods from the live catalogue.
- [ ] Create a request with a service, task details, address/location and ASAP or scheduled time.
- [ ] Location permission allow/deny/revoke and poor GPS are handled clearly.
- [ ] Confirm customer is not shown an invented helper, price, ETA or paid status while matching is still pending.
- [ ] Matching, offer/assignment, negotiation and locked agreed price display the server-authoritative state.
- [ ] Customer and helper chat messages are visible only to the request participants.
- [ ] Foreground location sharing starts/stops with user consent and is not described as background tracking.
- [ ] Helper marks work ready; completion code appears only in customer view; customer confirms and only then is request completed.
- [ ] Cancellation, issue report, reviews, routines, support and privacy actions persist remotely and survive restart.
- [ ] In-app notifications reflect actual server events; no SMS/email/push is claimed unless its provider has delivered it.

## 4. Helper application and approval

- [ ] Contact step validates legal name, email, phone and WhatsApp.
- [ ] Identity step requires a clear front image of the NIN card/slip; the applicant is not asked to type NIN digits.
- [ ] Additional document is optional. No selfie, profile photo or animal photo is requested.
- [ ] NIN image uploads to the private bucket through the authenticated evidence flow; files are never made public.
- [ ] File size, MIME type, content signature, ownership and checksum validation work.
- [ ] Upload remains quarantined until the private scanner marks it clean. A failed/unavailable scan must never mark a file clean.
- [ ] Only an authorised reviewer can open a temporary, application-scoped viewing link.
- [ ] Reviewer can accept/reject the document; each decision is audited.
- [ ] Reviewer opens the private NIN-card image after its security scan clears, records an accept/reject decision, and confirms phone/WhatsApp contact before approval.
- [ ] Server refuses approval unless the required NIN image is scan-clean and reviewer-accepted and contact is verified. No typed NIN value is collected from the applicant.
- [ ] After approval, helper profile, services and areas activate; online state remains off until the helper chooses availability.
- [ ] Helper matching still enforces approval, manual NIN status, verified phone, service, area, working schedule, fresh location and capacity.

## 5. Staff operations and deployment

- [ ] Assign an existing trusted account `verification_reviewer` or `operations_admin` through a trusted database-owner workflow.
- [ ] Deploy the scanner as a private single-replica container with protected `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; no public ingress.
- [ ] Confirm scanner poll, clean/infected/error paths, signature refresh behaviour, alerting and retry behaviour.
- [ ] Deploy `admin-web` to a protected staff-only origin and set only the public Supabase URL/publishable key in its frontend environment.
- [ ] Verify staff sign-in, role capability checks, helper queue, temporary image preview, audit decisions, complaints and operational access restrictions.
- [ ] Confirm support and operations roles are assigned only to named trusted staff.

## 6. Payment and provider verification

- [ ] Confirm the `PAYSTACK_SECRET_KEY` in Supabase is a Test key before any checkout test. Never paste the key into chat or the app.
- [ ] Verify the Paystack webhook URL and `charge.success` event.
- [ ] Run a controlled Test-mode transaction and confirm amount/currency verification and idempotent settlement before switching to live.
- [ ] Do not describe refunds, chargebacks automation or helper payouts as active; transfer/payout workflows are not activated.
- [ ] Configure and test custom SMTP delivery for confirmation and password-reset emails.
- [ ] Configure FCM v1 credentials/EAS and APNs before claiming external push delivery.
- [ ] Configure Twilio only if phone OTP/SMS is part of the intended release.
- [ ] Validate native maps configuration on the actual release build.

## 7. Physical-device and accessibility matrix

- [ ] Install on at least one supported Android phone and verify first launch and relaunch.
- [ ] Test a small screen, font scaling, safe areas, landscape behaviour where supported and keyboard avoidance.
- [ ] Test camera/photo-library allow, deny and revoke; test large images and poor network.
- [ ] Test location allow, deny, revoke, approximate GPS and unavailable GPS.
- [ ] Test app background/foreground during a job; confirm no false background-location claim.
- [ ] Test network loss/reconnect, duplicate taps, interrupted upload and retry.
- [ ] Test TalkBack labels, selected states, contrast, touch targets and reduced motion.
- [ ] Confirm app icons, Android launcher, splash, permission prompts and package identity.
- [ ] Install the exact artifact generated from final branch HEAD; no older APK is an acceptable substitute.

## 8. Current known blockers

- Private ClamAV scanner not deployed; evidence remains quarantined.
- No `verification_reviewer`, `operations_admin` or `support_agent` roles assigned in the live project.
- Admin portal source exists and CI builds it, but no production staff URL is deployed/verified.
- Custom SMTP provider not configured; email confirmation/reset delivery not production-verified.
- Supabase Google provider disabled; Google UI intentionally hidden.
- Push-provider delivery is not verified; GitHub Firebase config restoration does not by itself configure FCM v1/APNs delivery.
- Paystack secret is present but Test/Live mode is unknown; no end-to-end transaction test is confirmed.
- Phone OTP/Twilio is not configured.
- No physical-device QA or full UI end-to-end suite completed.
- Root package has no lockfile and several dependencies use wildcard versions, reducing build reproducibility.

## 9. Release decision

An APK may be built for internal diagnostics, but do not present it as a user-ready release until the specific release scope has all required services, staff, scan and device tests completed. A successful Gradle build or passing TypeScript check does not establish production readiness.
