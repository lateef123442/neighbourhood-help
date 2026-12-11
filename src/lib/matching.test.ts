import { describe, expect, it } from "vitest";
import type { Helper, ServiceRequest } from "../app/types";
import { findBestDemoHelper } from "./matching";

const request: ServiceRequest = {
  id: "NH-TEST",
  serviceId: "waste",
  taskTitle: "Waste collection",
  description: "Two bags",
  area: "Yaba",
  address: "14 Borno Way, Yaba",
  preferredWindow: "As soon as available",
  requestedOn: "Just now",
  requestedDate: "Today",
  recurring: null,
  status: "matching",
  helperId: null,
  completionCode: null,
  updates: [],
};

function helper(overrides: Partial<Helper> = {}): Helper {
  return {
    id: "helper-1",
    name: "Test Helper",
    initials: "TH",
    specialty: "Neighbourhood helper",
    services: ["waste"],
    areas: ["Yaba"],
    verification: "approved",
    photoChecked: true,
    available: true,
    rating: 4.8,
    completedJobs: 50,
    activeJobs: 1,
    maxActiveJobs: 4,
    colour: "mint",
    bio: "A fictional test provider.",
    phoneMasked: "Not available",
    ...overrides,
  };
}

describe("findBestDemoHelper", () => {
  it("selects a helper who satisfies every eligibility rule", () => {
    const candidate = helper();
    expect(findBestDemoHelper(request, [candidate])).toEqual(candidate);
  });

  it("never assigns pending, suspended or photo-unchecked helpers", () => {
    const candidates = [
      helper({ id: "pending", verification: "pending" }),
      helper({ id: "suspended", verification: "suspended" }),
      helper({ id: "photo-unchecked", photoChecked: false }),
    ];
    expect(findBestDemoHelper(request, candidates)).toBeNull();
  });

  it("requires the helper to offer the service and cover the neighbourhood", () => {
    const candidates = [
      helper({ id: "wrong-service", services: ["water"] }),
      helper({ id: "wrong-area", areas: ["Lekki"] }),
    ];
    expect(findBestDemoHelper(request, candidates)).toBeNull();
  });

  it("excludes unavailable helpers and helpers at capacity", () => {
    const candidates = [
      helper({ id: "offline", available: false }),
      helper({ id: "full", activeJobs: 4, maxActiveJobs: 4 }),
    ];
    expect(findBestDemoHelper(request, candidates)).toBeNull();
  });

  it("prefers the stronger eligible helper while keeping the choice deterministic", () => {
    const reliable = helper({ id: "reliable", rating: 4.9, completedJobs: 150, activeJobs: 0 });
    const busy = helper({ id: "busy", rating: 4.7, completedJobs: 20, activeJobs: 3 });
    expect(findBestDemoHelper(request, [busy, reliable])?.id).toBe("reliable");
    expect(findBestDemoHelper(request, [busy, reliable])?.id).toBe("reliable");
  });
});
