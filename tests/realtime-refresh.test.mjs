import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

test("request notifications refresh the active customer or helper workspace", () => {
  assert.match(app, /refreshWorkspaceFromNotification\(notification\)/);
  assert.match(app, /notification\.kind\.startsWith\("request\."\)/);
  assert.match(app, /if \(state\.mode === "helper"\)[\s\S]*?getHelperWork\(\)/);
  assert.match(app, /getCustomerRequests\(\)[\s\S]*?mapRemoteCustomerRequest/);
});

test("customer request screens refresh in the background with a fallback", () => {
  assert.match(app, /\["home", "requests", "request-detail"\]\.includes\(view\)/);
  assert.match(app, /setInterval\(\(\) => \{ void refresh\(\); \}, 60_000\)/);
});

test("helper home and job screens refresh in the background with a fallback", () => {
  assert.match(app, /\["home", "jobs", "requests"\]\.includes\(view\)/);
  assert.match(app, /setInterval\(\(\) => \{ void refresh\(\); \}, 60_000\)/);
});

test("notification refresh timers and realtime subscriptions are cleaned up", () => {
  assert.match(app, /if \(refreshTimer\) clearTimeout\(refreshTimer\)/);
  assert.match(app, /unsubscribe\(\);/);
});
