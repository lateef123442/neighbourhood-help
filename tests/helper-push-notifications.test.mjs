import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20270102133800_background_helper_offers_24h.sql", import.meta.url), "utf8");

test("background offer notifications deep-link to the matching helper request", () => {
  assert.match(app, /addNotificationResponseReceivedListener\(handlePushResponse\)/);
  assert.match(app, /getLastNotificationResponseAsync\(\)/);
  assert.match(app, /clearLastNotificationResponseAsync\(\)/);
  assert.match(app, /data\.kind !== "request\.offers_created"/);
  assert.match(app, /data\.requestId/);
  assert.match(app, /setView\("jobs"\)/);
  assert.match(app, /setFocusedHelperOfferRequestId\(matchingOffer \? requestId : null\)/);
});

test("a notification tap refreshes helper GPS before the server validates acceptance", () => {
  assert.match(app, /requestDeviceGpsPosition\(\)[\s\S]*?sendHelperLocationHeartbeat\(/);
  assert.match(app, /const matchingOffer = work\.offers\.find\(\(offer\) => offer\.request_id === requestId\)/);
});

test("the matching offer is sorted to the top and visibly highlighted", () => {
  assert.match(app, /orderedOffers = props\.focusRequestId/);
  assert.match(app, /orderedOffers\.map\(\(offer\)/);
  assert.match(app, /OPENED FROM NOTIFICATION/);
});

test("helper offers and their push notifications remain valid for up to 24 hours", () => {
  assert.match(migration, /interval '24 hours'/);
  assert.match(migration, /'ttl',86400/);
  assert.match(migration, /LEAST\(pg_catalog\.now\(\) \+ interval '24 hours', v_request\.created_at \+ interval '24 hours'\)/);
  assert.match(migration, /hp\.location_updated_at >= pg_catalog\.now\(\) - interval '24 hours'/);
});

test("the customer payment and helper earnings copy no longer claims payouts are not connected", () => {
  assert.doesNotMatch(app, /Payout is not connected yet/);
  assert.doesNotMatch(app, /Helper payouts are not connected yet/);
  assert.match(app, /Your wallet is credited only after Paystack confirms a completed customer payment/);
});
