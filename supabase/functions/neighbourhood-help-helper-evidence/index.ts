import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Evidence API environment is not configured.");

const BUCKET = "helper-verification-evidence";
const MAX_BYTES = 8 * 1024 * 1024;
const authClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers }); }
function isUuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
const kinds = ["profile_photo", "identity_front", "identity_back"] as const;
type EvidenceKind = typeof kinds[number];
const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
function allowedMime(kind: EvidenceKind, mime: unknown): mime is string {
  if (typeof mime !== "string" || !(mime in extensions)) return false;
  return kind !== "profile_photo" || mime.startsWith("image/");
}
function signatureMatches(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (mime === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  if (mime === "application/pdf") return bytes.length >= 5 && String.fromCharCode(...bytes.slice(0,5)) === "%PDF-";
  return false;
}
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2,"0")).join("");
}
async function ownedApplication(applicationId: string, userId: string) {
  const { data, error } = await admin.from("helper_applications")
    .select("id,status,user_id")
    .eq("id", applicationId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("APPLICATION_LOOKUP_FAILED");
  if (!data) throw new Error("APPLICATION_NOT_FOUND");
  if (!["submitted", "under_review", "more_information_required"].includes(data.status)) throw new Error("APPLICATION_NOT_OPEN");
  return data;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (!["GET", "POST"].includes(request.method)) return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to manage verification documents." } }, 401);
  const { data: authData, error: authError } = await authClient.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const userId = authData.user.id;

  if (request.method === "GET") {
    const { data: applications, error } = await admin.from("helper_applications").select("id,status")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(1);
    if (error) return json({ error: { code: "EVIDENCE_LOOKUP_FAILED", message: "Could not load verification status." } }, 503);
    if (!applications?.length) return json({ data: { evidence: [], upload_enabled: false } });
    const { data, error: evidenceError } = await admin.from("verification_evidence")
      .select("id,kind,mime_type,byte_size,scan_state,review_state,created_at")
      .eq("application_id", applications[0].id).is("deleted_at", null).order("created_at", { ascending: true });
    if (evidenceError) return json({ error: { code: "EVIDENCE_LOOKUP_FAILED", message: "Could not load verification status." } }, 503);
    return json({ data: { evidence: data ?? [], upload_enabled: ["submitted","under_review","more_information_required"].includes(applications[0].status) } });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }

  const action = input.action;
  const applicationId = input.applicationId;
  const kind = input.kind;
  if (!isUuid(applicationId) || typeof kind !== "string" || !kinds.includes(kind as EvidenceKind)) {
    return json({ error: { code: "INVALID_EVIDENCE_REQUEST", message: "Provide a valid application and document type." } }, 400);
  }
  let app;
  try { app = await ownedApplication(applicationId, userId); }
  catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "APPLICATION_NOT_FOUND") return json({ error: { code: message, message: "The helper application could not be found." } }, 404);
    if (message === "APPLICATION_NOT_OPEN") return json({ error: { code: message, message: "This application is not accepting documents." } }, 409);
    return json({ error: { code: "APPLICATION_LOOKUP_FAILED", message: "Could not verify application ownership." } }, 503);
  }

  if (action === "prepare") {
    const mimeType = input.mimeType;
    if (!allowedMime(kind as EvidenceKind, mimeType)) return json({ error: { code: "UNSUPPORTED_FILE_TYPE", message: "Use JPG, PNG or WebP for profile photos, and JPG, PNG, WebP or PDF for identity documents." } }, 400);
    const { data: existing, error: existingError } = await admin.from("verification_evidence")
      .select("id,scan_state,review_state,object_key")
      .eq("application_id", applicationId).eq("kind", kind).is("deleted_at", null);
    if (existingError) return json({ error: { code: "EVIDENCE_LOOKUP_FAILED", message: "Could not check existing evidence." } }, 503);
    if (existing?.length) {
      if (app.status !== "more_information_required" && !existing.every((row: { scan_state: string; review_state: string }) => row.scan_state === "rejected" || row.review_state === "rejected")) {
        return json({ error: { code: "EVIDENCE_ALREADY_SUBMITTED", message: "This document type is already on file. Wait for review or follow the information request." } }, 409);
      }
      const keys = existing.map((row: { object_key: string }) => row.object_key);
      await admin.from("verification_evidence").update({ deleted_at: new Date().toISOString() }).in("id", existing.map((row: { id: string }) => row.id));
      if (keys.length) await admin.storage.from(BUCKET).remove(keys);
    }
    const extension = extensions[mimeType as string];
    const objectKey = `${userId}/${applicationId}/${kind}/${crypto.randomUUID()}.${extension}`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(objectKey, { upsert: false });
    if (error || !data?.token) {
      console.error("Unable to create signed evidence upload", { code: error?.name, message: error?.message });
      return json({ error: { code: "UPLOAD_PREPARATION_FAILED", message: "Could not prepare a private document upload." } }, 503);
    }
    return json({ data: { bucket: BUCKET, path: objectKey, token: data.token, mimeType, maxBytes: MAX_BYTES } });
  }

  if (action === "finalize") {
    const objectKey = input.path;
    if (typeof objectKey !== "string" || !objectKey.startsWith(`${userId}/${applicationId}/${kind}/`) || !/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/i.test(objectKey.split("/").at(-1) ?? "")) {
      return json({ error: { code: "INVALID_UPLOAD_PATH", message: "The upload path does not belong to this application." } }, 400);
    }
    const { data: existing, error: lookupError } = await admin.from("verification_evidence")
      .select("id,kind,mime_type,byte_size,scan_state,review_state,created_at")
      .eq("object_key", objectKey).maybeSingle();
    if (lookupError) return json({ error: { code: "EVIDENCE_LOOKUP_FAILED", message: "Could not verify the upload." } }, 503);
    if (existing) return json({ data: existing });

    const mimeType = input.mimeType;
    if (!allowedMime(kind as EvidenceKind, mimeType)) return json({ error: { code: "UNSUPPORTED_FILE_TYPE", message: "The file type is not allowed." } }, 400);
    const { data: file, error: downloadError } = await admin.storage.from(BUCKET).download(objectKey);
    if (downloadError || !file) return json({ error: { code: "UPLOAD_NOT_FOUND", message: "The private upload was not found. Please retry." } }, 404);
    if (file.size <= 0 || file.size > MAX_BYTES) {
      await admin.storage.from(BUCKET).remove([objectKey]);
      return json({ error: { code: "INVALID_FILE_SIZE", message: "The document must be smaller than 8 MB." } }, 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!signatureMatches(bytes, mimeType as string)) {
      await admin.storage.from(BUCKET).remove([objectKey]);
      return json({ error: { code: "FILE_SIGNATURE_MISMATCH", message: "The file contents do not match the selected document type." } }, 400);
    }
    if (kind === "profile_photo" && (mimeType === "application/pdf" || file.size > 5 * 1024 * 1024)) {
      await admin.storage.from(BUCKET).remove([objectKey]);
      return json({ error: { code: "INVALID_PROFILE_PHOTO", message: "Profile photos must be an image under 5 MB." } }, 400);
    }
    const checksum = await sha256(bytes);
    const { data: inserted, error: insertError } = await admin.from("verification_evidence").insert({
      application_id: applicationId,
      kind,
      object_key: objectKey,
      mime_type: mimeType,
      byte_size: file.size,
      checksum_sha256: checksum,
      scan_state: "quarantined",
      review_state: "pending",
    }).select("id,kind,mime_type,byte_size,scan_state,review_state,created_at").single();
    if (insertError || !inserted) {
      console.error("Evidence metadata insert failed", { code: insertError?.code, message: insertError?.message });
      return json({ error: { code: "EVIDENCE_RECORD_FAILED", message: "The upload is stored privately but its verification record could not be saved. Contact support before retrying." } }, 503);
    }
    await admin.from("audit_events").insert({
      actor_id: userId, action: "helper_evidence.uploaded_quarantined", resource_type: "helper_application",
      resource_id: applicationId, reason_code: kind,
      metadata: { evidenceId: inserted.id, byteSize: file.size, mimeType, checksumSha256: checksum },
    });
    return json({ data: inserted }, 201);
  }

  return json({ error: { code: "INVALID_ACTION", message: "Use prepare or finalize." } }, 400);
});