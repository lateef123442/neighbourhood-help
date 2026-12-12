export type RequestState =
  | "matching" | "assigned" | "on_the_way" | "in_progress"
  | "awaiting_confirmation" | "completed" | "cancelled";

const transitions: Record<RequestState, readonly RequestState[]> = {
  matching: ["assigned", "cancelled"],
  assigned: ["on_the_way", "cancelled"],
  on_the_way: ["in_progress"],
  in_progress: ["awaiting_confirmation"],
  awaiting_confirmation: ["completed"],
  completed: [],
  cancelled: [],
};

export function canTransitionRequest(from: RequestState, to: RequestState): boolean {
  return transitions[from].includes(to);
}

export function customerCanCancel(status: RequestState): boolean {
  return status === "matching" || status === "assigned";
}

export function isFutureDate(value: string, now = new Date()): boolean {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() > now.getTime();
}

