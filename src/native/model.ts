export type AppMode = "customer" | "helper";
export type RequestStatus = "matching" | "assigned" | "on_the_way" | "in_progress" | "awaiting_confirmation" | "completed" | "cancelled";
export type PaymentState = "not_required" | "unpaid" | "paid" | "waived" | "refund_pending" | "refunded";
export type TrackingSource = "device" | "simulation";

export interface GeoPoint { latitude: number; longitude: number; accuracy?: number; updatedAt: string; }
export interface Service { id: string; name: string; shortName: string; description: string; icon: string; color: string; background: string; amountMinor?: number | null; currency?: string | null; }
export interface LaunchServiceGroup extends Service { serviceIds: string[]; }
export interface Helper {
  id: string; name: string; initials: string; specialty: string; services: string[]; areas: string[];
  approved: boolean; identityChecked: boolean; available: boolean; rating: number; completedJobs: number; maxActiveJobs: number;
}
export interface ServiceRequest {
  id: string; serviceId: string; taskTitle: string; description: string; area: string; address: string;
  preferredWindow: string; scheduledAt?: string; requestedOn: string; status: RequestStatus; paymentState?: PaymentState; helperId: string | null; helperName?: string | null; helperPhone?: string | null; helperPhotoUrl?: string | null; completionCode: string | null; customerBudgetMinor?: number | null; agreedPriceMinor?: number | null; agreedCurrency?: string | null;
  customerLocation?: GeoPoint; helperLocation?: GeoPoint; trackingSource?: TrackingSource; locationSharingActive?: boolean; trackingProgress: number;
}
export interface Routine { id: string; serviceId: string; title: string; address: string; frequency: string; nextDate: string; scheduledAt?: string; active: boolean; }
export interface SupportMessage { id: string; author: "customer" | "support"; text: string; time: string; }
export interface HelperSupportMessage { id: string; author: "helper" | "support"; text: string; time: string; }
export interface NotificationPreferences { requestUpdates: boolean; routineReminders: boolean; communityNews: boolean; smsRequestUpdates: boolean; smsRoutineReminders: boolean; }
export interface HelperAvailabilitySchedule { days: number[]; startTime: string; endTime: string; }
export interface ServiceReview { id: string; requestId: string; helperId: string; rating: number; comment: string; submittedAt: string; }
export interface SupportCase { id: string; requestId: string; category: string; description: string; status: string; createdAt: string; }
export interface HelperEvidenceStatus {
  id: string;
  kind: "identity_front" | "identity_back";
  mime_type: string;
  byte_size: number;
  review_state: "pending" | "accepted" | "rejected";
  created_at: string;
}

export interface HelperApplicationDraft {
  fullName: string;
  specialty?: string;
  email: string;
  phone: string;
  whatsappPhone: string;
  manualNinStatus?: string;
  reviewDueAt?: string | null;
  services: string[];
  areas: string[];
  available: boolean;
  verificationConsent: boolean;
  identityDocumentFrontUri?: string;
  identityDocumentBackUri?: string;
  status: "pending";
  submittedAt: string;
  remoteStatus?: string;
  reviewerNote?: string | null;
  evidenceStatus?: HelperEvidenceStatus[];
}
export interface AppState {
  entryCompleted: boolean;
  hasLocalCustomerProfile: boolean;
  helperApplication: HelperApplicationDraft | null;
  mode: AppMode; customerName: string; email: string; phone: string; area: string; savedAddresses: string[];
  helperOnline: boolean; helperProfile: Helper | null; helperAvailabilitySchedule: HelperAvailabilitySchedule; notificationPreferences: NotificationPreferences; requests: ServiceRequest[]; routines: Routine[]; messages: SupportMessage[]; helperMessages: HelperSupportMessage[]; reviews: ServiceReview[]; supportCases: SupportCase[]; declinedRequestIds: string[];
}

export let SERVICES: Service[] = [
  { id: "waste", name: "Waste Disposal", shortName: "Waste", description: "Household waste collection and responsible disposal.", icon: "trash-outline", color: "#26765E", background: "#E5F2EC" },
  { id: "water", name: "Water delivery", shortName: "Water", description: "Drinking and household water delivered.", icon: "water-outline", color: "#337AA8", background: "#E6F1F8" },
  { id: "market", name: "Errands and Market", shortName: "Errands & Market", description: "Market shopping, groceries, toiletries, item pickup and everyday neighbourhood errands.", icon: "basket-outline", color: "#A86B35", background: "#F8EEE2" },
  { id: "gas", name: "Cooking gas", shortName: "Gas", description: "Arrange a refill or cylinder delivery.", icon: "flame-outline", color: "#B36D32", background: "#FAEFE2" },
  { id: "laundry", name: "Laundry", shortName: "Laundry", description: "Pickup, wash, fold and return.", icon: "shirt-outline", color: "#7862A8", background: "#F0ECF8" },
  { id: "cleaning", name: "Cleaning", shortName: "Cleaning", description: "Room, hostel, apartment and compound cleaning.", icon: "sparkles-outline", color: "#A35F7C", background: "#F7EAF0" },
  { id: "plumbing", name: "Plumbing", shortName: "Plumbing", description: "Leaks, blocked sinks and everyday fixes.", icon: "water", color: "#347E91", background: "#E7F2F3" },
  { id: "electrical", name: "Electrical repairs", shortName: "Electrical", description: "Help with household electrical faults.", icon: "flash-outline", color: "#A77B2F", background: "#F7F0E2" },
  { id: "parcel", name: "Parcel pickup", shortName: "Parcel", description: "Collect and deliver a parcel locally.", icon: "cube-outline", color: "#26765E", background: "#E5F2EC" },
  { id: "moving", name: "Lifting & moving", shortName: "Moving", description: "A helping hand with bulky items.", icon: "car-outline", color: "#A86B35", background: "#F8EEE2" }
];

// These are the real service IDs used by requests and helper qualification.
// Plumbing and electrical are separate skills even though customers see one group.
export const LAUNCH_SERVICE_ORDER = ["laundry", "cleaning", "market", "water", "plumbing", "electrical", "waste"] as const;
export const LAUNCH_SERVICE_IDS: ReadonlySet<string> = new Set(LAUNCH_SERVICE_ORDER);

export function getLaunchServices(): Service[] {
  return LAUNCH_SERVICE_ORDER
    .map((id) => SERVICES.find((service) => service.id === id))
    .filter((service): service is Service => Boolean(service));
}

export function getLaunchServiceGroups(): LaunchServiceGroup[] {
  const definitions = [
    { id: "laundry", name: "Laundry", shortName: "Laundry", description: "Pickup, washing, ironing, folding and delivery.", icon: "shirt-outline", serviceIds: ["laundry"] },
    { id: "cleaning", name: "Cleaning", shortName: "Cleaning", description: "Room, hostel, apartment and compound cleaning.", icon: "sparkles-outline", serviceIds: ["cleaning"] },
    { id: "market", name: "Errands and Market", shortName: "Errands & Market", description: "Shopping, groceries, toiletries, item pickup and everyday errands.", icon: "basket-outline", serviceIds: ["market"] },
    { id: "water", name: "Water", shortName: "Water", description: "Drinking water and household water supply.", icon: "water-outline", serviceIds: ["water"] },
    { id: "plumbing-electrical", name: "Plumbing and Electrical", shortName: "Plumbing & Electrical", description: "Pipe and tap repairs, leaks, drains, sockets, switches and lighting.", icon: "construct-outline", serviceIds: ["plumbing", "electrical"] },
    { id: "waste", name: "Waste Disposal", shortName: "Waste", description: "Reliable household waste collection and disposal.", icon: "trash-outline", serviceIds: ["waste"] },
  ];
  return definitions.map((definition) => {
    const matched = definition.serviceIds
      .map((id) => SERVICES.find((service) => service.id === id))
      .filter((service): service is Service => Boolean(service));
    if (!matched.length) return null;
    const { serviceIds: _serviceIds, ...display } = definition;
    return { ...matched[0], ...display, serviceIds: matched.map((service) => service.id) };
  }).filter((group): group is LaunchServiceGroup => group !== null);
}

export let SERVICE_AREAS: string[] = ["Yaba", "Surulere", "Gbagada", "Ikeja", "Lekki", "Maryland", "Victoria Island", "Ajah"];

export function applyRemoteCatalogue(
  remoteServices: Array<{ id: string; name: string; description: string; icon: string; amount_minor?: number | null; currency?: string | null }>,
  remoteAreas: string[],
): void {
  const existing = new Map(SERVICES.map((service) => [service.id, service]));
  const nextServices = remoteServices.map((remote) => {
    const fallback = existing.get(remote.id);
    return {
      id: remote.id,
      name: remote.name,
      shortName: fallback?.shortName ?? remote.name,
      description: remote.description || fallback?.description || remote.name,
      icon: remote.icon || fallback?.icon || "apps-outline",
      color: fallback?.color ?? "#26765E",
      background: fallback?.background ?? "#E5F2EC",
      amountMinor: remote.amount_minor ?? null,
      currency: remote.currency ?? null,
    };
  });
  if (nextServices.length > 0) {
    // Keep inactive legacy services available for old requests and receipts,
    // while the remote active catalogue controls what new users can select.
    const remoteIds = new Set(nextServices.map((service) => service.id));
    SERVICES = [...SERVICES.filter((service) => !remoteIds.has(service.id)), ...nextServices];
  }
  if (remoteAreas.length > 0) SERVICE_AREAS = [...remoteAreas];
}


export const HELPERS: Helper[] = [
  { id: "helper-kemi", name: "Kemi Adebayo", initials: "KA", specialty: "Home and errands helper", services: ["waste", "water", "market", "parcel"], areas: ["Yaba", "Surulere", "Gbagada"], approved: true, identityChecked: true, available: true, rating: 4.9, completedJobs: 184, maxActiveJobs: 4 },
  { id: "helper-samuel", name: "Samuel Okeke", initials: "SO", specialty: "Home repair technician", services: ["plumbing", "electrical"], areas: ["Yaba", "Ikeja", "Surulere"], approved: true, identityChecked: true, available: true, rating: 4.8, completedJobs: 126, maxActiveJobs: 3 },
  { id: "helper-ify", name: "Ifeoma Nwosu", initials: "IN", specialty: "Household essentials", services: ["water", "gas", "market"], areas: ["Yaba", "Gbagada", "Maryland"], approved: true, identityChecked: true, available: true, rating: 4.9, completedJobs: 207, maxActiveJobs: 4 },
  { id: "helper-zainab", name: "Zainab Bello", initials: "ZB", specialty: "Cleaning and laundry", services: ["cleaning", "laundry"], areas: ["Yaba", "Surulere", "Ikeja"], approved: true, identityChecked: true, available: true, rating: 5.0, completedJobs: 93, maxActiveJobs: 3 },
  { id: "helper-pending", name: "Chuka Eze", initials: "CE", specialty: "General errands", services: ["market", "parcel", "moving"], areas: ["Yaba", "Ikeja"], approved: false, identityChecked: false, available: true, rating: 0, completedJobs: 0, maxActiveJobs: 2 }
];

export const INITIAL_STATE: AppState = {
  entryCompleted: false, hasLocalCustomerProfile: false, helperApplication: null,
  mode: "customer", customerName: "Sarah Adeyemi", email: "sarah.adeyemi@example.com", phone: "+234 803 555 0192",
  area: "Yaba", savedAddresses: ["14 Borno Way, Alagomeji, Yaba", "8 Herbert Macaulay Way, Yaba"],
  helperOnline: true, helperProfile: null, helperAvailabilitySchedule: { days: [1, 2, 3, 4, 5, 6], startTime: "09:00", endTime: "17:00" }, notificationPreferences: { requestUpdates: true, routineReminders: true, communityNews: false, smsRequestUpdates: false, smsRoutineReminders: false }, helperMessages: [{ id: "helper-msg-1", author: "support", text: "Welcome to the helper workspace. Keep service-related updates in the app and contact support here when you need assistance.", time: "Welcome" }], reviews: [], supportCases: [], declinedRequestIds: [],
  requests: [
    {
      id: "NH-2048", serviceId: "waste", taskTitle: "Household waste pickup",
      description: "Three tied bags at the back entrance. Please call when you arrive.",
      area: "Yaba", address: "14 Borno Way, Alagomeji, Yaba", preferredWindow: "Today · As soon as available",
      requestedOn: "Today, 8:42 AM", status: "in_progress", helperId: "helper-kemi", completionCode: "482916",
      customerLocation: { latitude: 6.5244, longitude: 3.3792, updatedAt: "2026-12-12T08:42:00.000Z" },
      helperLocation: { latitude: 6.5212, longitude: 3.3759, updatedAt: "2026-12-12T09:24:00.000Z" },
      trackingSource: "simulation", trackingProgress: 58
    },
    {
      id: "NH-2051", serviceId: "water", taskTitle: "Two large water dispensers",
      description: "Please deliver two sealed dispensers to the flat.", area: "Yaba",
      address: "8 Herbert Macaulay Way, Yaba", preferredWindow: "Tomorrow · Morning",
      requestedOn: "Yesterday, 4:16 PM", status: "matching", helperId: null, completionCode: null, trackingProgress: 0
    },
    {
      id: "NH-1984", serviceId: "market", taskTitle: "Market shopping",
      description: "A small list of fresh vegetables and pantry items.", area: "Yaba",
      address: "14 Borno Way, Alagomeji, Yaba", preferredWindow: "Yesterday · Afternoon",
      requestedOn: "Monday, 2:10 PM", status: "completed", helperId: "helper-kemi", completionCode: null, trackingProgress: 100
    }
  ],
  routines: [
    { id: "RT-101", serviceId: "waste", title: "Weekly waste collection", address: "14 Borno Way, Alagomeji, Yaba", frequency: "Weekly", nextDate: "13 Dec", active: true },
    { id: "RT-102", serviceId: "water", title: "Water refill", address: "8 Herbert Macaulay Way, Yaba", frequency: "Every 2 weeks", nextDate: "16 Dec", active: true },
    { id: "RT-103", serviceId: "laundry", title: "Laundry pickup", address: "14 Borno Way, Alagomeji, Yaba", frequency: "Weekly", nextDate: "Paused", active: false }
  ],
  messages: [
    { id: "msg-1", author: "support", text: "Hi Sarah 👋 Welcome to Neighbourhood Help. Need a hand with a request? We're right here.", time: "Yesterday, 4:10 PM" },
    { id: "msg-2", author: "customer", text: "I'd like to know how the completion code works.", time: "Yesterday, 4:12 PM" },
    { id: "msg-3", author: "support", text: "You share the code only after the helper has finished and you're happy with the work. It helps confirm completion.", time: "Yesterday, 4:13 PM" }
  ]
};

export function helperCanReceiveRequest(helper: Helper, request: ServiceRequest, activeJobs: number): boolean {
  return helper.approved && helper.identityChecked && helper.available && activeJobs < helper.maxActiveJobs
    && helper.services.includes(request.serviceId) && helper.areas.includes(request.area);
}

export function customerCanCancelRequest(request: Pick<ServiceRequest, "status">): boolean {
  return request.status === "matching" || request.status === "assigned";
}

export function canUseLocalCustomerProfile(hasProfile: boolean, savedEmail: string, attemptedEmail: string): boolean {
  if (!hasProfile) return true;
  return savedEmail.trim().toLowerCase() === attemptedEmail.trim().toLowerCase();
}

export function customerCanConfirmCompletion(request: Pick<ServiceRequest, "status" | "completionCode">): boolean {
  return request.status === "awaiting_confirmation"
    && typeof request.completionCode === "string"
    && /^\d{6}$/.test(request.completionCode);
}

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
    const match = /^([0-9]{2}):([0-9]{2})$/.exec(value);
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

export function serviceFor(id: string): Service { return SERVICES.find((service) => service.id === id) ?? SERVICES[0]; }
export function statusLabel(status: RequestStatus): string {
  const labels: Record<RequestStatus, string> = {
    matching: "Finding a helper", assigned: "Helper assigned", on_the_way: "On the way",
    in_progress: "In progress", awaiting_confirmation: "Ready to confirm", completed: "Completed", cancelled: "Cancelled"
  };
  return labels[status];
}
