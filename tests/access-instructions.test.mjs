import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

test("gate and flat details are optional customer request instructions", () => {
  assert.match(app, /Gate or flat details <Text[^>]*>\(optional\)<\/Text>/);
  assert.match(app, /accessibilityLabel="Gate or flat details \(optional\)" value=\{gateNote\} onChangeText=\{setGateNote\}/);
  assert.match(app, /gateNote\.trim\(\) \? `Access details: \${gateNote\.trim\(\)}`/);
  assert.doesNotMatch(app, /disabled=\{[^}]*gateNote/);
});

test("helpers see access instructions on matching offers and assigned jobs", () => {
  assert.match(app, /function splitRequestDetails\(description: string\)/);
  assert.match(app, /orderedOffers\.length \? orderedOffers\.map\(\(offer\) => \{[\s\S]*?splitRequestDetails\(offer\.description\)/);
  assert.match(app, /ACCESS INSTRUCTIONS[\s\S]*requestDetails\.accessDetails/);
  assert.match(app, /const requestDetails = splitRequestDetails\(job\.description\)/);
});
