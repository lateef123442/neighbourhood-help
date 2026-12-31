import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../supabase/migrations/20261231215000_rematch_open_requests_for_new_helpers.sql");
const app = read("../App.tsx");

test("still-open matching requests are rechecked every minute", () => {
  assert.match(migration, /status='matching'::public\.request_status/);
  assert.match(migration, /interval '1 minute'/);
  assert.match(migration, /created_at\s*>=\s*pg_catalog\.now\(\)-interval '24 hours'/);
});

test("existing live offers do not block newly eligible helpers from receiving an offer", () => {
  assert.doesNotMatch(migration, /NOT EXISTS\s*\(SELECT 1 FROM public\.request_offers ro WHERE ro\.request_id=sr\.id AND ro\.status='offered'::public\.offer_status AND ro\.expires_at>pg_catalog\.now\(\)\)/i);
  assert.match(migration, /match_service_request_to_helpers\(v_request_id\)/);
  assert.match(migration, /count\(\*\).*request_offers.*<15/s);
});

test("all new offers still pass through the existing strict nearby-helper matcher", () => {
  assert.match(migration, /PERFORM public\.match_service_request_to_helpers\(v_request_id\)/);
  assert.match(migration, /match_service_request_to_helpers skips helpers who/);
  assert.match(migration, /<15/);
});

test("helper workspace labels the feed as available requests", () => {
  assert.match(app, /<SectionHeading title="Available requests" \/>/);
  assert.match(app, /No available requests right now/);
});
