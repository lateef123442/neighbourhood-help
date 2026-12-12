import { describe, expect, it } from "vitest";
import { advanceTripPreview } from "./tripTracking";
import type { GeoPoint } from "../app/types";

const destination: GeoPoint = { latitude: 6.5244, longitude: 3.3792, updatedAt: "2026-12-12T08:00:00Z" };

describe("advanceTripPreview", () => {
  it("moves the demo marker toward the saved customer pin", () => {
    const result = advanceTripPreview(destination, undefined, 0);
    expect(result.progress).toBe(20);
    expect(result.point.latitude).toBeLessThan(destination.latitude + 0.008);
    expect(result.point.longitude).toBeGreaterThan(destination.longitude - 0.006);
  });

  it("clamps progress at 100 and lands exactly on the destination", () => {
    const result = advanceTripPreview(destination, undefined, 90, 25);
    expect(result.progress).toBe(100);
    expect(result.point.latitude).toBe(destination.latitude);
    expect(result.point.longitude).toBe(destination.longitude);
  });

  it("keeps progress within the expected range", () => {
    expect(advanceTripPreview(destination, undefined, 100).progress).toBe(100);
    expect(advanceTripPreview(destination, undefined, -20).progress).toBe(0);
  });
});
