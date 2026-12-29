export type PaystackWebhookVerification = {
  valid: boolean;
  mode?: "modern" | "legacy";
  reason?: "SIGNATURE_MISSING" | "INVALID_SIGNATURE" | "INVALID_TIMESTAMP" | "WEBHOOK_SECRET_NOT_CONFIGURED";
};

const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function hmacSha512(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

function parseModernSignature(header: string): { timestamp: string; signatures: string[] } | null {
  const parts = header.split(",").map((part) => part.trim());
  const timestampParts = parts.filter((part) => part.startsWith("t="));
  if (timestampParts.length !== 1) return null;
  const timestamp = timestampParts[0].slice(2);
  if (!/^\d{10,}$/.test(timestamp)) return null;

  const signatures = parts
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3).split(":"))
    .filter((pair) => pair.length === 2 && pair[0].startsWith("whk_") && /^[a-f0-9]{128}$/i.test(pair[1]))
    .map((pair) => pair[1].toLowerCase());
  if (signatures.length === 0) return null;
  return { timestamp, signatures };
}

export async function verifyPaystackWebhookSignature(input: {
  rawBody: string;
  legacySignature: string | null;
  modernSignature: string | null;
  apiSecret: string | null;
  webhookSecret: string | null;
  nowSeconds?: number;
}): Promise<PaystackWebhookVerification> {
  const legacy = input.legacySignature?.trim().toLowerCase() ?? "";
  const modern = input.modernSignature?.trim() ?? "";

  if (modern && input.webhookSecret) {
    const parsed = parseModernSignature(modern);
    if (!parsed) return { valid: false, mode: "modern", reason: "INVALID_SIGNATURE" };
    const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
    const timestamp = Number(parsed.timestamp);
    if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > 300) {
      return { valid: false, mode: "modern", reason: "INVALID_TIMESTAMP" };
    }
    const expected = await hmacSha512(input.webhookSecret, `${parsed.timestamp}.${input.rawBody}`);
    return parsed.signatures.some((candidate) => constantTimeEqual(expected, candidate))
      ? { valid: true, mode: "modern" }
      : { valid: false, mode: "modern", reason: "INVALID_SIGNATURE" };
  }

  // During migration Paystack can send both headers. Until the whsec_ value is
  // installed, continue to authenticate the legacy header with the live API key.
  if (legacy && input.apiSecret) {
    const expected = await hmacSha512(input.apiSecret, input.rawBody);
    return constantTimeEqual(expected, legacy)
      ? { valid: true, mode: "legacy" }
      : { valid: false, mode: "legacy", reason: "INVALID_SIGNATURE" };
  }

  if (modern && !input.webhookSecret) {
    return { valid: false, mode: "modern", reason: "WEBHOOK_SECRET_NOT_CONFIGURED" };
  }
  return { valid: false, reason: "SIGNATURE_MISSING" };
}
