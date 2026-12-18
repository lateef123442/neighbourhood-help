# Private helper evidence scanner

This is a single-replica, private-network ClamAV worker for `helper-verification-evidence`. It downloads quarantined objects from the Neighbourhood Help Supabase Storage bucket using server-side credentials, verifies byte size and SHA-256 again, scans the temporary local file with ClamAV, and calls the server-role-only `record_helper_evidence_scan_result` RPC. The identity file contents are not uploaded to VirusTotal or a public scanning service. ClamAV signature updates download signatures only; file scanning occurs inside this container. The container refreshes ClamAV signatures at startup and every six hours. If a scheduled refresh fails, it pauses scanning and retries on the next poll; it never continues processing evidence with a known failed refresh. Configure the private orchestrator to restart the worker and alert an operator if refreshes repeatedly fail.

## Required container secrets

- `SUPABASE_URL` — `https://czfkfufhpigdxgaooaua.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` — set only as a protected container secret; never commit it, expose it in logs, put it in Expo, or send it in chat.

Optional settings: `POLL_INTERVAL_MS` (default 30000; minimum 10000) and `BATCH_SIZE` (default 5; maximum 20). Run exactly one replica until a dedicated queue-claim/lease mechanism is installed.

## Deploy

Build with `docker build -t neighbourhood-help-evidence-scanner .`, then run on a private container host with the two secrets. Do not expose a public ingress port. Give the service only outbound access to the Supabase project and ClamAV signature mirrors. Persist `/var/lib/clamav` on a small volume if the container host supports it, to avoid downloading signatures on every restart.

## Safety behaviour

- The scanner reads only rows with `scan_state = 'quarantined'` and `deleted_at IS NULL`.
- Size or checksum mismatch is reported as rejected.
- ClamAV clean -> `scan_state = 'clean'`; infected -> `scan_state = 'rejected'`.
- Network, database or scanner errors do not mark a file clean or rejected; the row stays quarantined for retry. If freshclam fails, the scanner process does not start and no files are scanned with stale signatures.
- The worker logs evidence IDs and outcome only, never names, phone numbers, object keys, file contents or credentials.
- Reviewer access remains blocked until the scan result is clean and the human reviewer separately accepts the evidence.

This worker source is prepared but is **not deployed**. It requires a private container runtime and the service-role key as a protected secret before it can process files. The production launch must not proceed while documents remain quarantined.


## Current Neighbourhood Help approval rule (18 December 2026)

A helper application requires a typed 11-digit NIN and a private image of the NIN card/slip (`identity_front`). A second supporting document (`identity_back`) is optional. The mobile application does not request a selfie, profile photo or animal photo.

The required NIN-card image remains quarantined until this worker reports a clean scan. A human reviewer then opens a temporary, application-scoped viewing link and records a separate accept/reject decision. The final server-side approval procedure refuses approval unless the `identity_front` record is non-deleted, `scan_state = 'clean'` and `review_state = 'accepted'`, as well as the existing audited NIN-card image inspection and manual contact confirmation.

**Deployment status:** the worker source and image validation workflow exist, but the worker is not deployed. Until a private scanner host is configured and monitored, new uploads must remain quarantined and helper applications cannot be approved. Never manually mark a document clean or expose the service-role key.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. The required image is private, quarantined until a malware scan passes, then opened through a short-lived reviewer link for a separate accept/reject decision. Contact confirmation is performed separately. No selfie or profile photo is required.
