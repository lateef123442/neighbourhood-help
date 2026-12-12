import type { GeoPoint } from "../app/types";

export interface TripPreviewStep {
  point: GeoPoint;
  progress: number;
}

/** Move a preview marker toward the customer's saved pin. This is not live GPS. */
export function advanceTripPreview(
  destination: GeoPoint,
  current: GeoPoint | undefined,
  currentProgress = 0,
  step = 20,
): TripPreviewStep {
  const progress = Math.max(0, Math.min(100, currentProgress + step));
  const from = current ?? {
    latitude: destination.latitude + 0.008,
    longitude: destination.longitude - 0.006,
    updatedAt: new Date().toISOString(),
  };
  const point = progress >= 100 ? { ...destination, updatedAt: new Date().toISOString() } : {
    latitude: Number((from.latitude + (destination.latitude - from.latitude) * 0.28).toFixed(6)),
    longitude: Number((from.longitude + (destination.longitude - from.longitude) * 0.28).toFixed(6)),
    updatedAt: new Date().toISOString(),
  };
  return { point, progress };
}
