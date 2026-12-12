import test from "node:test";
import assert from "node:assert/strict";
import { canTransitionRequest, customerCanCancel, isFutureDate, type RequestState } from "../src/domain/request-state.js";

const states: RequestState[] = ["matching", "assigned", "on_the_way", "in_progress", "awaiting_confirmation", "completed", "cancelled"];

test("request lifecycle permits only the documented next step", () => {
  assert.equal(canTransitionRequest("matching", "assigned"), true);
  assert.equal(canTransitionRequest("assigned", "on_the_way"), true);
  assert.equal(canTransitionRequest("on_the_way", "in_progress"), true);
  assert.equal(canTransitionRequest("in_progress", "awaiting_confirmation"), true);
  assert.equal(canTransitionRequest("awaiting_confirmation", "completed"), true);
  assert.equal(canTransitionRequest("matching", "completed"), false);
  assert.equal(canTransitionRequest("completed", "in_progress"), false);
  assert.equal(canTransitionRequest("cancelled", "assigned"), false);
});

test("customer cancellation is limited to matching and assigned requests", () => {
  assert.equal(customerCanCancel("matching"), true);
  assert.equal(customerCanCancel("assigned"), true);
  for (const state of states.filter((value) => value !== "matching" && value !== "assigned")) {
    assert.equal(customerCanCancel(state), false, `${state} must not be cancellable by the customer`);
  }
});

test("scheduled requests must be valid future timestamps", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");
  assert.equal(isFutureDate("2026-12-12T12:01:00.000Z", now), true);
  assert.equal(isFutureDate("2026-12-12T11:59:00.000Z", now), false);
  assert.equal(isFutureDate("not-a-date", now), false);
});

