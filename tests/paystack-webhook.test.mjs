import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyPaystackWebhookSignature } from "../supabase/functions/neighbourhood-help-payments/webhook.ts";

const body = JSON.stringify({ event: "charge.success", data: { reference: "nh_test_reference" } });
const hmac = (secret, value) => createHmac("sha512", secret).update(value).digest("hex");
const common = { rawBody: body, apiSecret: "sk_live_example_only", webhookSecret: null, legacySignature: null, modernSignature: null, nowSeconds: 1_800_000_000 };

test("accepts a valid legacy X-Paystack-Signature using the live API secret", async () => {
  const result = await verifyPaystackWebhookSignature({ ...common, legacySignature: hmac(common.apiSecret, body) });
  assert.deepEqual(result, { valid: true, mode: "legacy" });
});

test("accepts the current Paystack-Signature with timestamp and whsec secret", async () => {
  const timestamp = String(common.nowSeconds);
  const webhookSecret = "whsec_example_signing_secret";
  const signature = hmac(webhookSecret, `${timestamp}.${body}`);
  const result = await verifyPaystackWebhookSignature({
    ...common,
    webhookSecret,
    modernSignature: `t=${timestamp},v1=whk_example:${signature}`,
  });
  assert.deepEqual(result, { valid: true, mode: "modern" });
});

test("rejects stale modern webhook timestamps", async () => {
  const webhookSecret = "whsec_example_signing_secret";
  const timestamp = String(common.nowSeconds - 301);
  const signature = hmac(webhookSecret, `${timestamp}.${body}`);
  const result = await verifyPaystackWebhookSignature({
    ...common,
    webhookSecret,
    modernSignature: `t=${timestamp},v1=whk_example:${signature}`,
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "INVALID_TIMESTAMP");
});

test("uses the verified legacy header during migration if whsec has not been added", async () => {
  const legacySignature = hmac(common.apiSecret, body);
  const result = await verifyPaystackWebhookSignature({
    ...common,
    legacySignature,
    modernSignature: `t=${common.nowSeconds},v1=whk_pending:${"a".repeat(128)}`,
  });
  assert.deepEqual(result, { valid: true, mode: "legacy" });
});

test("rejects a body modified after signing", async () => {
  const result = await verifyPaystackWebhookSignature({
    ...common,
    rawBody: `${body} `,
    legacySignature: hmac(common.apiSecret, body),
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "INVALID_SIGNATURE");
});


test("does not trust the modern webhook header without its signing secret", async () => {
  const timestamp = String(common.nowSeconds);
  const result = await verifyPaystackWebhookSignature({
    ...common,
    modernSignature: `t=${timestamp},v1=whk_example:${"b".repeat(128)}`,
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "WEBHOOK_SECRET_NOT_CONFIGURED");
});
