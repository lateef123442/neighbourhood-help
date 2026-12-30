import test from "node:test";
import assert from "node:assert/strict";
import {
  HELPERS,
  INITIAL_STATE,
  SERVICES,
  LAUNCH_SERVICE_IDS,
  getLaunchServices,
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

test("an approved, identity-verified and available helper matches service and area", () => {
  assert.equal(helperCanReceiveRequest(eligibleHelper, sampleRequest, 0), true);
});

test("a helper without approval cannot receive a request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, approved: false }, sampleRequest, 0), false);
});

test("a helper without a completed identity review cannot receive a request", () => {
  assert.equal(helperCanReceiveRequest({ ...eligibleHelper, identityChecked: false }, sampleRequest, 0), false);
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

test("the launch includes all six selected categories and keeps plumbing/electrical separately qualified", () => {
  assert.deepEqual(getLaunchServices().map((service) => service.id), ["laundry", "cleaning", "market", "water", "plumbing", "electrical", "waste"]);
  for (const deferred of ["gas", "parcel", "moving"]) {
    assert.equal(LAUNCH_SERVICE_IDS.has(deferred), false);
    assert.equal(getLaunchServices().some((service) => service.id === deferred), false);
  }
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


test("helper work schedule accepts a booked request inside a selected Lagos weekday and time range", () => {
  const schedule = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };
  const mondayTenLagos = new Date("2026-12-14T09:00:00.000Z");
  assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: mondayTenLagos.toISOString() }), true);
});

test("helper work schedule rejects requests outside selected Lagos days and time window", () => {
  const schedule = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };
  const saturdayTenLagos = new Date("2026-12-12T09:00:00.000Z");
  const mondayEveningLagos = new Date("2026-12-14T17:00:00.000Z");
  assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: saturdayTenLagos.toISOString() }), false);
  assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: mondayEveningLagos.toISOString() }), false);
});

test("as-soon-as-available requests use the current Lagos day and time for schedule eligibility", () => {
  const schedule = { days: [1], startTime: "09:00", endTime: "17:00" };
  const mondayTenLagos = new Date("2026-12-14T09:00:00.000Z");
  assert.equal(helperScheduleAllowsRequest(schedule, {}, mondayTenLagos), true);
});

test("a previously eligible offer is rejected after the helper shortens Lagos working hours", () => {
  const booked = new Date("2026-12-14T15:30:00.000Z");
  const original = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" };
  const updated = { days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "16:00" };
  assert.equal(helperScheduleAllowsRequest(original, { scheduledAt: booked.toISOString() }), true);
  assert.equal(helperScheduleAllowsRequest(updated, { scheduledAt: booked.toISOString() }), false);
});

test("schedule checks use Lagos weekday and time even when the phone timezone is UTC", () => {
  const originalTimezone = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    const schedule = { days: [1], startTime: "00:00", endTime: "01:00" };
    const instantNearMidnight = new Date("2026-12-13T23:30:00.000Z");
    assert.equal(instantNearMidnight.getUTCDay(), 0, "The UTC instant is still Sunday");
    assert.equal(helperScheduleAllowsRequest(schedule, { scheduledAt: instantNearMidnight.toISOString() }), true);
    assert.equal(helperScheduleAllowsRequest(schedule, {}, instantNearMidnight), true);
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
});


test("first customer can claim an unused local preview profile", () => {
  assert.equal(canUseLocalCustomerProfile(false, "", "new@example.com"), true);
});

test("a claimed local profile rejects another email but normalises case and spaces", () => {
  assert.equal(canUseLocalCustomerProfile(true, "Ahmed@Example.com", " other@example.com "), false);
  assert.equal(canUseLocalCustomerProfile(true, " Ahmed@Example.com ", "ahmed@example.com"), true);
});
