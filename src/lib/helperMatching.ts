import type { Helper, ServiceRequest } from "../app/types";

/** A request is visible to a helper only when every trust and coverage gate passes. */
export function helperCanReceiveRequest(helper: Helper, request: ServiceRequest): boolean {
  return helper.verification === "approved"
    && helper.photoChecked
    && helper.available
    && helper.activeJobs < helper.maxActiveJobs
    && helper.services.includes(request.serviceId)
    && helper.areas.includes(request.area);
}
