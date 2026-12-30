import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

test("sign out finishes before the app exposes the sign-in screen", () => {
  const start = app.indexOf("const signOut = () => Alert.alert(");
  const end = app.indexOf("\n\n  const patchRequest", start);
  assert.ok(start >= 0 && end > start, "sign-out handler should exist");
  const handler = app.slice(start, end);
  assert.match(handler, /await signOutCustomer\(\)/);
  assert.ok(handler.indexOf("await signOutCustomer()") < handler.indexOf("setCurrentAuthUserId(null)"));
  assert.doesNotMatch(handler, /void signOutCustomer\(\)/);
});

test("customer chat verifies the current Supabase session before opening", () => {
  const start = app.indexOf("const openRequestChat = async");
  const end = app.indexOf("const refreshActiveRequestChat", start);
  assert.ok(start >= 0 && end > start, "chat opener should exist");
  const handler = app.slice(start, end);
  assert.match(handler, /getCurrentAuthProfile\(\)/);
  assert.match(handler, /Sign in required/);
  assert.match(handler, /Please sign in to use chat\./);
});
