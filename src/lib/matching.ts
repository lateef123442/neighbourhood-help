import type { Helper, ServiceRequest } from "../app/types";
import { HELPERS } from "../data/demoData";

/**
 * Local demo matcher only. Production matching must run on the server,
 * enforce transactional assignment and use trusted availability data.
 */
export function findBestDemoHelper(
  request: ServiceRequest,
  helpers: Helper[] = HELPERS,
): Helper | null {
  const eligible = helpers.filter((helper) => {
    const isApproved = helper.verification === "approved" && helper.photoChecked;
    const offersService = helper.services.includes(request.serviceId);
    const coversArea = helper.areas.includes(request.area);
    const hasCapacity = helper.activeJobs < helper.maxActiveJobs;
    return isApproved && helper.available && offersService && coversArea && hasCapacity;
  });

  if (!eligible.length) return null;

  return [...eligible].sort((a, b) => {
    const score = (helper: Helper) =>
      helper.rating * 12 +
      Math.min(helper.completedJobs, 200) * 0.08 -
      helper.activeJobs * 5;
    return score(b) - score(a);
  })[0];
}
