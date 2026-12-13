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
