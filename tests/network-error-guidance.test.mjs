import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const api = read("../src/native/api.ts");
const entry = read("../src/native/EntryFlow.tsx");
const app = read("../App.tsx");

test("native DNS and fetch failures are converted to safe retry guidance", () => {
  assert.match(api, /unknownhostexception/);
  assert.match(api, /no address associated with hostname/);
  assert.match(api, /network request failed/);
  assert.match(api, /Check your internet connection and try again later\./);
  assert.match(api, /export function isBackendNetworkError/);
});

test("email, Google and password-reset sign-in errors use the shared safe formatter", () => {
  assert.match(entry, /isBackendNetworkError\(error\)/);
  assert.match(entry, /backendErrorMessage\(error,/);
  assert.doesNotMatch(entry, /error instanceof Error \? error\.message/);
});

test("helper connection failure is not presented as failed approval or account deactivation", () => {
  assert.match(app, /setHelperSessionStatus\(connectionUnavailable \? "offline" : "blocked"\)/);
  assert.match(app, /helperConnectionProblem\("Helper workspace"\)/);
  assert.match(app, /Your helper account has not been marked inactive/);
  assert.match(app, /STATUS TEMPORARILY UNAVAILABLE/);
});

test("helper workspace uses one session loader instead of two parallel startup fetches", () => {
  assert.match(app, /if \(!loaded \|\| state\.mode !== "helper" \|\| !currentAuthUserId\) return;\s*void refreshLiveHelperWork\(\);/);
  assert.doesNotMatch(app, /const load = async \(\) => \{\s*setHelperSessionStatus\("loading"\);\s*try \{\s*const profile = await getCurrentAuthProfile\(\);/);
});
