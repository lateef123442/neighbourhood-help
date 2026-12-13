import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const pollIntervalMs = Math.max(10_000, Number(process.env.POLL_INTERVAL_MS ?? 30_000));
const batchSize = Math.min(20, Math.max(1, Number(process.env.BATCH_SIZE ?? 5)));
const signatureRefreshIntervalMs = 6 * 60 * 60 * 1000;
const bucket = "helper-verification-evidence";
if (!supabaseUrl || !serviceRoleKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured as container secrets.");

const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const scannerVersion = await commandOutput("clamscan", ["--version"]);
const scannerReference = `clamav:${scannerVersion.trim().slice(0, 160)}`;
let stopping = false;
// entrypoint.sh refreshes signatures before Node starts. Refresh again every
// six hours so a long-running worker never silently scans with stale rules.
let lastSignatureRefreshAt = Date.now();
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function commandOutput(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "ignore"] });
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(output) : reject(new Error(`${command} exited with ${code}`)));
  });
}
async function refreshSignaturesIfDue() {
  if (Date.now() - lastSignatureRefreshAt < signatureRefreshIntervalMs) return;
  // Fail closed: a failed update throws, so runBatch will not scan any files.
  await commandOutput("freshclam", ["--quiet", "--stdout"]);
  lastSignatureRefreshAt = Date.now();
  console.log(JSON.stringify({ event: "clamav_signatures_refreshed" }));
}
function scanFile(path) {
  return new Promise((resolve, reject) => {
    const child = spawn("clamscan", ["--no-summary", "--stdout", path], { stdio: ["ignore", "ignore", "ignore"] });
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("CLAMSCAN_TIMEOUT")); }, 120_000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve("clean");
      else if (code === 1) resolve("rejected");
      else reject(new Error(`CLAMSCAN_ERROR_${code}`));
    });
  });
}
async function scanEvidence(row) {
  const directory = await mkdtemp(join(tmpdir(), "nh-evidence-"));
  const localPath = join(directory, "evidence.bin");
  try {
    const { data: file, error: downloadError } = await supabase.storage.from(bucket).download(row.object_key);
    if (downloadError || !file) throw new Error("PRIVATE_DOWNLOAD_FAILED");
    if (file.size !== Number(row.byte_size) || file.size <= 0 || file.size > 8 * 1024 * 1024) {
      await report(row, row.checksum_sha256, "rejected", "clamav:size-mismatch");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const checksum = sha256(bytes);
    if (checksum !== String(row.checksum_sha256).trim()) {
      await report(row, checksum, "rejected", "clamav:checksum-mismatch");
      return;
    }
    await writeFile(localPath, bytes, { mode: 0o600, flag: "wx" });
    const result = await scanFile(localPath);
    await report(row, checksum, result, scannerReference);
    console.log(JSON.stringify({ event: "evidence_scan_completed", evidenceId: row.id, result }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
async function report(row, checksum, result, reference) {
  const { error } = await supabase.rpc("record_helper_evidence_scan_result", {
    p_evidence_id: row.id,
    p_checksum_sha256: checksum,
    p_scan_result: result,
    p_scanner_reference: reference.slice(0, 200),
  });
  if (error) throw new Error(`SCAN_RESULT_RPC_FAILED:${error.code ?? "unknown"}`);
}
async function runBatch() {
  await refreshSignaturesIfDue();
  const { data, error } = await supabase.from("verification_evidence")
    .select("id,object_key,mime_type,byte_size,checksum_sha256,scan_state,review_state,created_at")
    .eq("scan_state", "quarantined")
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(batchSize);
  if (error) throw new Error(`EVIDENCE_QUEUE_READ_FAILED:${error.code ?? "unknown"}`);
  for (const row of data ?? []) {
    if (stopping) break;
    try { await scanEvidence(row); }
    catch (error) {
      // No clear/reject result is written on scanner or infrastructure failure; evidence stays quarantined.
      console.error(JSON.stringify({ event: "evidence_scan_retry_required", evidenceId: row.id, code: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN" }));
    }
  }
}

console.log(JSON.stringify({ event: "private_evidence_scanner_started", scanner: scannerReference, pollIntervalMs, batchSize, signatureRefreshHours: 6 }));
while (!stopping) {
  try { await runBatch(); }
  catch (error) { console.error(JSON.stringify({ event: "scanner_batch_failed", code: error instanceof Error ? error.message.slice(0, 100) : "UNKNOWN" })); }
  if (!stopping) await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
}
console.log(JSON.stringify({ event: "private_evidence_scanner_stopped" }));
