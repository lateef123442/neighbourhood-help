import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const model = read("../src/native/model.ts");
const app = read("../App.tsx");
const migration = read("../supabase/migrations/20261230113000_launch_service_catalogue.sql");

test("the launch catalogue includes the six agreed customer categories in order", () => {
  assert.match(model, /LAUNCH_SERVICE_ORDER = \["laundry", "cleaning", "market", "water", "plumbing", "electrical", "waste"\]/);
  assert.match(model, /id: "market", name: "Errands and Market"/);
  assert.match(model, /id: "waste", name: "Waste Disposal"/);
  assert.match(model, /id: "cleaning", name: "Cleaning"/);
});

test("customers see six categories while plumbing and electrical retain separate provider skills", () => {
  const groups = model.slice(model.indexOf("export function getLaunchServiceGroups"), model.indexOf("export let SERVICE_AREAS"));
  assert.match(groups, /id: "plumbing-electrical", name: "Plumbing and Electrical"/);
  assert.match(groups, /serviceIds: \["plumbing", "electrical"\]/);
  assert.match(groups, /id: "market", name: "Errands and Market"/);
  assert.match(app, /getLaunchServiceGroups\(\)/);
  assert.match(app, /Alert\.alert\("Plumbing and Electrical"[\s\S]*startCompose\("plumbing"\)[\s\S]*startCompose\("electrical"\)/);
  assert.match(app, /getLaunchServices\(\)\.map\(\(service\)/);
});

test("the remote active catalogue preserves hidden legacy service metadata for old requests", () => {
  assert.match(model, /const remoteIds = new Set\(nextServices\.map\(\(service\) => service\.id\)\)/);
  assert.match(model, /SERVICES = \[\.\.\.SERVICES\.filter\(\(service\) => !remoteIds\.has\(service\.id\)\), \.\.\.nextServices\]/);
});

test("the launch migration enables only the agreed service IDs and disables deferred ones", () => {
  assert.match(migration, /ARRAY\['laundry', 'cleaning', 'market', 'water', 'plumbing', 'electrical', 'waste'\]/);
  assert.match(migration, /WHEN 'market' THEN 'Errands and Market'/);
  assert.match(migration, /WHEN 'waste' THEN 'Waste Disposal'/);
});

test("live helper availability stays off until the helper explicitly switches it on", () => {
  assert.doesNotMatch(app, /enableOnlineAutomatically|autoOnlineAttemptRef/);
  assert.match(app, /accessibilityLabel="Live helper availability"/);
  assert.match(app, /props\.onAvailability\(available\)/);
  assert.match(app, /const changeHelperAvailability = async \(available: boolean\)/);
  assert.match(app, /if \(!available\) \{[\s\S]*setHelperAvailability\(false\)/);
  assert.match(app, /const position = await requestDeviceGpsPosition\(\);[\s\S]*setHelperAvailability\(true,/);
});
