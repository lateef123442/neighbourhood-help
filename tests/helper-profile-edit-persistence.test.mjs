import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("App.tsx");
const api = read("src/native/api.ts");
const edge = read("supabase/functions/neighbourhood-help-helper-applications/index.ts");
const migration = read("supabase/migrations/20270102115614_helper_self_service_profile_updates.sql");

test("approved helper edit screen is initialized from the approved remote profile", () => {
  assert.match(app, /helperProfileForEditing: Helper = isApprovedHelperProfile/);
  assert.match(app, /services: state\.helperApplication\.services\.filter\(\(serviceId\) => LAUNCH_SERVICE_IDS\.has\(serviceId\)\)/);
  assert.match(app, /areas: state\.helperApplication\.areas/);
});

test("approved helper save uses the authenticated PATCH endpoint, not local-only preview state", () => {
  assert.match(app, /updateApprovedHelperProfile\(\{ fullName: profile\.name, specialty: profile\.specialty, services: profile\.services, areas: profile\.areas \}\)/);
  assert.match(api, /authenticatedHelperApplicationFetch\("PATCH"/);
  assert.match(edge, /request\.method === "PATCH"/);
  assert.match(edge, /admin\.rpc\("update_approved_helper_profile"/);
});

test("profile update synchronizes application and matching records without changing approval state", () => {
  assert.match(migration, /DELETE FROM public\.helper_application_services/);
  assert.match(migration, /DELETE FROM public\.helper_services/);
  assert.match(migration, /DELETE FROM public\.helper_application_areas/);
  assert.match(migration, /DELETE FROM public\.helper_areas/);
  assert.match(migration, /'approved'/);
  assert.match(migration, /helper_profile\.updated/);
  assert.doesNotMatch(migration, /approval_state\s*=\s*'pending'/i);
});
