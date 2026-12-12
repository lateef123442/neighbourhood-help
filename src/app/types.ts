export type ScreenId = "home" | "requests" | "routines" | "inbox" | "you";

export type ServiceCategory = "Everyday" | "Home care" | "Repairs" | "Delivery";
export type RequestStatus =
  | "matching"
  | "no_helper"
  | "assigned"
  | "on_the_way"
  | "in_progress"
  | "awaiting_confirmation"
  | "completed"
  | "cancelled";

export type VerificationStatus = "approved" | "pending" | "suspended";
export type RoutineFrequency = "Weekly" | "Every 2 weeks" | "Monthly";
export type RoutineStatus = "active" | "paused";

export interface Service {
  id: string;
  name: string;
  shortName: string;
  description: string;
  category: ServiceCategory;
  icon: string;
  tint: string;
  popular?: boolean;
  supportsRecurring?: boolean;
}

export interface Helper {
  id: string;
  name: string;
  initials: string;
  specialty: string;
  services: string[];
  areas: string[];
  verification: VerificationStatus;
  photoChecked: boolean;
  available: boolean;
  rating: number;
  completedJobs: number;
  activeJobs: number;
  maxActiveJobs: number;
  colour: string;
  bio: string;
  phoneMasked: string;
}

export interface JobUpdate {
  id: string;
  title: string;
  detail: string;
  dateLabel: string;
  done: boolean;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
  accuracy?: number;
  heading?: number | null;
  updatedAt: string;
}

export type TrackingSource = "device" | "simulation";

export interface ServiceRequest {
  id: string;
  serviceId: string;
  taskTitle: string;
  description: string;
  area: string;
  address: string;
  preferredWindow: string;
  requestedOn: string;
  requestedDate: string;
  recurring: RoutineFrequency | null;
  status: RequestStatus;
  helperId: string | null;
  completionCode: string | null;
  updates: JobUpdate[];
  attachmentName?: string;
  locationCoordinates?: GeoPoint;
  helperLocation?: GeoPoint;
  trackingProgress?: number;
  trackingSource?: TrackingSource;
}

export interface Routine {
  id: string;
  serviceId: string;
  title: string;
  address: string;
  area: string;
  frequency: RoutineFrequency;
  nextDate: string;
  status: RoutineStatus;
  icon: string;
}

export interface SupportMessage {
  id: string;
  author: "customer" | "support";
  text: string;
  time: string;
  requestId?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  time: string;
  unread: boolean;
  kind: "request" | "routine" | "support";
}

export interface DemoState {
  customer: {
    name: string;
    initials: string;
    email: string;
    phone: string;
    memberSince: string;
  };
  area: string;
  savedAddresses: string[];
  requests: ServiceRequest[];
  routines: Routine[];
  supportMessages: SupportMessage[];
  notifications: NotificationItem[];
  preferences: {
    push: boolean;
    serviceUpdates: boolean;
    routineReminders: boolean;
  };
}

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  matching: "Waiting for a helper",
  no_helper: "No helper available",
  assigned: "Helper assigned",
  on_the_way: "On the way",
  in_progress: "Work in progress",
  awaiting_confirmation: "Confirm completion",
  completed: "Completed",
  cancelled: "Cancelled",
};
