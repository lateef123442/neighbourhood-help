export function helperScheduleAllowsRequest(
  schedule: HelperAvailabilitySchedule,
  request: Pick<ServiceRequest, "scheduledAt">,
  now: Date = new Date(),
): boolean {
  const target = request.scheduledAt ? new Date(request.scheduledAt) : now;
  if (Number.isNaN(target.getTime())) return false;

  // Nigeria uses West Africa Time (UTC+01:00) throughout the year.
  // Convert the absolute request instant to Lagos wall-clock time so a
  // helper's phone timezone cannot change server-matching eligibility.
  const lagosTarget = new Date(target.getTime() + 60 * 60 * 1000);
  if (!schedule.days.includes(lagosTarget.getUTCDay())) return false;

  const toMinutes = (value: string) => {
    const match = /^(\\d{2}):(\\d{2})$/.exec(value);
    if (!match) return Number.NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    return hours < 24 && minutes < 60 ? hours * 60 + minutes : Number.NaN;
  };
  const start = toMinutes(schedule.startTime);
  const end = toMinutes(schedule.endTime);
  const requested = lagosTarget.getUTCHours() * 60 + lagosTarget.getUTCMinutes();
  return Number.isFinite(start) && Number.isFinite(end) && start < end && requested >= start && requested < end;
}
