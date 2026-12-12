import { describe, expect, it } from "vitest";
import { helperCanReceiveRequest } from "./helperMatching";
import type { Helper, ServiceRequest } from "../app/types";

const helper: Helper = {
  id: "h1", name: "Kemi Adebayo", initials: "KA", specialty: "Home helper",
  services: ["waste"], areas: ["Yaba"], verification: "approved", photoChecked: true,
  available: true, rating: 4.9, completedJobs: 20, activeJobs: 1, maxActiveJobs: 3,
  colour: "mint", bio: "Sample", phoneMasked: "Hidden",
};
const request: ServiceRequest = {
  id: "NH-1", serviceId: "waste", taskTitle: "Waste pickup", description: "Two bags",
  area: "Yaba", address: "14 Borno Way, Yaba", preferredWindow: "Morning", requestedOn: "Now",
  requestedDate: "Today", recurring: null, status: "matching", helperId: null, completionCode: null,
  updates: [],
};

describe("helperCanReceiveRequest", () => {
  it("allows an approved, photo-checked and available helper in the matching area", () => {
    expect(helperCanReceiveRequest(helper, request)).toBe(true);
  });
  it("blocks pending, unchecked, offline, full and out-of-area helpers", () => {
    expect(helperCanReceiveRequest({ ...helper, verification: "pending" }, request)).toBe(false);
    expect(helperCanReceiveRequest({ ...helper, photoChecked: false }, request)).toBe(false);
    expect(helperCanReceiveRequest({ ...helper, available: false }, request)).toBe(false);
    expect(helperCanReceiveRequest({ ...helper, activeJobs: 3 }, request)).toBe(false);
    expect(helperCanReceiveRequest({ ...helper, areas: ["Ikeja"] }, request)).toBe(false);
  });
});
