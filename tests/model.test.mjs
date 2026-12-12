import test from "node:test";
import assert from "node:assert/strict";
import {
  HELPERS,
  INITIAL_STATE,
  SERVICES,
  helperCanReceiveRequest,
  customerCanCancelRequest,
  canUseLocalCustomerProfile,
  customerCanConfirmCompletion,
  helperScheduleAllowsRequest,
  serviceFor,
  statusLabel,
} from "../src/native/model.ts";

const eligibleHelper = HELPERS.find((helper) => helper.id === "helper-kemi");
const sampleRequest = INITIAL_STATE.requests[0];

assert.ok(eligibleHelper, "The seeded Kemi helper fixture should exist");

test("an approved, photo-checked and available helper matches service and area", () => {
  assert.equal(helperCanReceiveRequest(eligibleHelper, sampleRequest, 0), true);
});

test("a helper without approval cannot receive a request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, approved: false }, sampleRequest, 0), false);
});

test("a helper without a completed photo check cannot receive a request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, photoChecked: false }, sampleRequest, 0), false);
});

test("an offline helper cannot receive a request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, available: false }, sampleRequest, 0), false);
});

test("a helper outside the service catalogue match cannot receive the request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, services: ["plumbing"] }, sampleRequest, 0), false);
});

test("a helper outside the request area cannot receive the request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, areas: ["Lekki"] }, sampleRequest, 0), false);
});

test("a helper at their active-job capacity cannot receive another request", () => {
  assert.equal(helperCanReceiveRequest(eligibleHelper, sampleRequest, eligibleHelper.maxActiveJobs), false);
});

test("a helper below capacity remains eligible", () => {
  assert.equal(helperCanReceiveRequest(eligibleHelper, sampleRequest, eligibleHelper.maxActiveJobs - 1), true);
});

test("serviceFor returns a known service and has a safe unknown-id fallback", () => {
  assert.equal(serviceFor("water").id, "water");
  assert.equal(serviceFor("missing-service").id, SERVICES[0].id);
});

test("all request states have a non-empty customer-facing label", () => {
  const states = ["matching", "assigned", "on_the_way", "in_progress", "awaiting_confirmation", "completed", "cancelled"];
  for (const state of states) {
    assert.equal(typeof statusLabel(state), "string");
    assert.ok(statusLabel(state).length > 0);
  }
});

test("the local preview starts with empty reviews and issue reports", () => {
  assert.deepEqual(INITIAL_STATE.reviews, []);
  assert.deepEqual(INITIAL_STATE.supportCases, []);
});


test("customers can cancel only matching or newly assigned requests", () => {
  assert.equal(customerCanCancelRequest({ status: "matching" }), true);
  assert.equal(customerCanCancelRequest({ status: "assigned" }), true);
  assert.equal(customerCanCancelRequest({ status: "on_the_way" }), false);
  assert.equal(customerCanCancelRequest({ status: "in_progress" }), false);
  assert.equal(customerCanCancelRequest({ status: "completed" }), false);
});

test("completion requires awaiting confirmation and a six-digit code", () => {
  assert.equal(customerCanConfirmCompletion({ status: "awaiting_confirmation", completionCode: "482916" }), true);
  assert.equal(customerCanConfirmCompletion({ status: "awaiting_confirmation", completionCode: null }), false);
  assert.equal(customerCanConfirmCompletion({ status: "in_progress", completionCode: "482916" }), false);
  assert.equal(customerCanConfirmCompletion({ status: "awaiting_confirmation", completionCode: "123" }), false);
});


test("helper work schedule accepts a booked request inside a selected weekday and time range", () => {
  const schedule = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };
  const mondayTen = new Date(2026, 11, 14, 10, 0, 0, 0);
  assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: mondayTen.toISOString() }), true);
});

test("helper work schedule rejects requests outside selected days and time window", () => {
  const schedule = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };
  const saturdayTen = new Date(2026, 11, 12, 10, 0, 0, 0);
  const mondayEvening = new Date(2026, 11, 14, 18, 0, 0, 0);
  assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: saturdayTen.toISOString() }), false);
  assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: mondayEvening.toISOString() }), false);
});

test("as-soon-as-available requests use the current local day and time for schedule eligibility", () => {
  const schedule = { days: [1], startTime: "09:00", endTime: "17:00" };
  const mondayTen = new Date(2026, 11, 14, 10, 0, 0, 0);
  assert.equal(helperScheduleAllowsRequest(schedule, {}, mondayTen), true);
});

test("a previously eligible offer is rejected after the helper shortens working hours", () => {
  const booked = new Date(2026, 11, 14, 16, 30, 0, 0);
  const original = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };
  const updated = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "16:00" };
  assert.equal(helperScheduleAllowsRequest(original, { scheduledAt: booked.toISOString() }), true);
  assert.equal(helperScheduleAllowsRequest(updated, { scheduledAt: booked.toISOString() }), false);
});


test("first customer can claim an unused local preview profile", () => {
  assert.equal(canUseLocalCustomerProfile(false, "", "new@example.com"), true);
});

test("a claimed local profile rejects another email but normalises case and spaces", () => {
  assert.equal(canUseLocalCustomerProfile(true, "Ahmed@Example.com", " other@example.com "), false);
  assert.equal(canUseLocalCustomerProfile(true, " Ahmed@Example.com ", "ahmed@example.com"), true);
});
