import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const fn = readFileSync(new URL("../supabase/functions/neighbourhood-help-request-chats/index.ts", import.meta.url), "utf8");

test("chat thread reuses loaded request and message data instead of repeating summary queries", () => {
  assert.match(fn, /Build the response from data already loaded above/);
  assert.match(fn, /const latestMessage = messages\[messages.length - 1\]/);
  const openThread = fn.slice(fn.indexOf("const latestMessage = messages[messages.length - 1]"));
  assert.doesNotMatch(openThread, /chatSummary\(chat,actorId\)/);
});

test("chat price-event checks and proposal lookup run together", () => {
  assert.match(fn, /const \[existingEventsResult, proposalsResult\] = await Promise\.all\(/);
  assert.match(fn, /existingProposalIds/);
  assert.match(fn, /missingProposalEvents/);
});

test("chat history and counterpart profile load concurrently", () => {
  assert.match(fn, /const \[messagesResult, counterpartName\] = await Promise\.all\(/);
  assert.match(fn, /profileName\(isCustomer \? offer\.helper_id : serviceRequest\.customer_id/);
});
