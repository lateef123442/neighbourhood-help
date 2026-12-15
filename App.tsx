import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo, ActivityIndicator, Alert, Animated, AppState as NativeAppState, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView,
  Share, StatusBar, StyleSheet, Switch, Text as NativeText, TextInput as NativeTextInput, View
} from "react-native";
import { useFonts } from "expo-font";
import { Poppins_400Regular } from "@expo-google-fonts/poppins/400Regular";
import { Poppins_600SemiBold } from "@expo-google-fonts/poppins/600SemiBold";
import { Poppins_700Bold } from "@expo-google-fonts/poppins/700Bold";
import { Poppins_800ExtraBold } from "@expo-google-fonts/poppins/800ExtraBold";
import { Poppins_900Black } from "@expo-google-fonts/poppins/900Black";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Observe, ObserveRoot } from "expo-observe";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as ImagePicker from "expo-image-picker";
import MapView, { Marker } from "react-native-maps";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AppState, GeoPoint, Helper, HELPERS, INITIAL_STATE, HelperAvailabilitySchedule, HelperSupportMessage, NotificationPreferences, RequestStatus, PaymentState, Routine, Service, ServiceReview, SupportCase,
  ServiceRequest, SERVICES, SERVICE_AREAS, HelperEvidenceStatus, applyRemoteCatalogue, customerCanCancelRequest, customerCanConfirmCompletion, helperCanReceiveRequest, helperScheduleAllowsRequest, serviceFor, statusLabel
} from "./src/native/model";
import { palette as C } from "./src/native/theme";
import { getBackendSnapshot, getCurrentAuthProfile, signInCustomer, signOutCustomer, signUpCustomer, handleAuthRedirect, createServiceRequest, getCustomerRequests, cancelCustomerRequest, getRequestPriceNegotiation, sendPriceCounterOffer, acceptNegotiatedPrice, getMyRequestChats, getRequestChat, sendRequestChatMessage, subscribeToRequestChatMessages, getMyHelperApplication, submitHelperApplication, getMyHelperEvidence, uploadHelperEvidence, getHelperWork, setHelperAvailability, sendHelperLocationHeartbeat, startRequestLocationSharing, publishRequestLocation, stopRequestLocationSharing, getRequestLiveLocation, respondToHelperOffer, updateHelperJobStatus, confirmHelperJobCompletion, issueCustomerCompletionCode, getVerificationReviewQueue, getReviewerEvidenceLink, reviewHelperEvidence, decideHelperApplication, getMyNotifications, markNotificationRead, markAllNotificationsRead, subscribeToMyNotifications, registerExpoPushToken, unregisterExpoPushToken, getHelperAvailabilitySchedule, saveHelperAvailabilitySchedule, startHelperPhoneVerification, confirmHelperPhoneVerification, getMyCustomerWorkflows, createCustomerReview, createCustomerSupportCase, sendCustomerSupportMessage, saveCustomerRoutine, setCustomerRoutineStatus, updateCustomerNotificationPreferences, getMyPrivacyRequests, requestMyDataExport, requestMyAccountDeletion, cancelMyPrivacyRequest, getPaystackQuote, createPaystackCheckout, verifyPaystackPayment, getSupportContact, getAdminOverview, getAdminSupportQueue, saveAdminService, saveAdminArea, setAdminFixedPrice, clearAdminFixedPrice, setAdminSupportPhone, createAdminServiceQuote, replyAdminSupportCase, closeAdminSupportCase, respondToServiceQuote } from "./src/native/api";
import { EntryFlow, HelperApplicationStatusScreen } from "./src/native/EntryFlow";
import type { CustomerEntryProfile, HelperApplicationDraft } from "./src/native/EntryFlow";
import type { RemoteHelperWork, RemoteHelperOffer, RemoteHelperJob, RemotePriceNegotiation, RemoteRequestChat, RemoteRequestChatMessage, HelperJobStage, RemoteReviewQueue, RemoteReviewEvidence, RemoteNotification, RemoteSupportMessage, RemotePrivacyRequest, PaystackCheckout, PaystackQuote, AdminOverview, AdminSupportQueue, AdminSupportMessage } from "./src/native/api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

type TabId = "home" | "requests" | "routines" | "inbox" | "jobs" | "earnings" | "you";
type ViewId = TabId | "all-services" | "compose" | "routine-compose" | "request-detail" | "request-chat" | "notifications" | "addresses" | "profile-edit" | "helper-profile-edit" | "notification-settings" | "application-status" | "helper-application-edit" | "review-compose" | "issue-report" | "trust-safety" | "operations-preview" | "operations-dashboard" | "helper-phone-verification" | "privacy-data" | "helper-schedule" | "payments" | "earnings" | "help-centre" | "admin-services";
const STORAGE_KEY = "neighbourhood-help-native-demo-v1";
const CURRENT_HELPER_ID = "helper-kemi";


function mapRemoteHelperApplication(remote: { full_name: string; phone_e164: string; services: string[]; areas: string[]; availability_preference: boolean; submitted_at?: string | null; status: string }, email: string, evidence: HelperEvidenceStatus[] = []): HelperApplicationDraft {
  return {
    fullName: remote.full_name, email, phone: remote.phone_e164, services: remote.services ?? [],
    areas: remote.areas ?? [], available: remote.availability_preference, verificationConsent: true,
    status: "pending", submittedAt: remote.submitted_at ?? new Date().toISOString(), remoteStatus: remote.status,
    evidenceStatus: evidence,
  };
}

function poppinsFamily(weight: unknown, existing?: string): string {
  if (existing) return existing;
  const value = String(weight ?? "400");
  if (value === "900") return "Poppins_900Black";
  if (value === "800") return "Poppins_800ExtraBold";
  if (value === "700" || value === "bold") return "Poppins_700Bold";
  if (value === "600") return "Poppins_600SemiBold";
  return "Poppins_400Regular";
}
function Text(props: React.ComponentProps<typeof NativeText>) {
  const flat = StyleSheet.flatten(props.style) ?? {};
  return <NativeText {...props} style={[props.style, { fontFamily: poppinsFamily(flat.fontWeight, flat.fontFamily) }]} />;
}
function TextInput(props: React.ComponentProps<typeof NativeTextInput>) {
  const flat = StyleSheet.flatten(props.style) ?? {};
  return <NativeTextInput {...props} style={[props.style, { fontFamily: poppinsFamily(flat.fontWeight, flat.fontFamily) }]} />;
}

function haptic() { Haptics.selectionAsync().catch(() => undefined); }
function formatTime(value?: string) {
  if (!value) return "Not shared yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Recently" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function trackingRegion(customer?: GeoPoint, helper?: GeoPoint) {
  const points = [customer, helper].filter((point): point is GeoPoint => Boolean(point));
  if (!points.length) return { latitude: 6.5244, longitude: 3.3792, latitudeDelta: 0.012, longitudeDelta: 0.012 };
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const latitudeSpan = Math.max(...latitudes) - Math.min(...latitudes);
  const longitudeSpan = Math.max(...longitudes) - Math.min(...longitudes);
  return {
    latitude: (Math.max(...latitudes) + Math.min(...latitudes)) / 2,
    longitude: (Math.max(...longitudes) + Math.min(...longitudes)) / 2,
    latitudeDelta: Math.max(0.008, latitudeSpan * 2.2),
    longitudeDelta: Math.max(0.008, longitudeSpan * 2.2),
  };
}

function AppButton(props: { label: string; onPress: () => void; variant?: "primary" | "secondary" | "quiet" | "danger"; icon?: keyof typeof Ionicons.glyphMap; disabled?: boolean; loading?: boolean; compact?: boolean }) {
  const variant = props.variant ?? "primary";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={props.label} accessibilityState={{ disabled: Boolean(props.disabled || props.loading), busy: Boolean(props.loading) }} disabled={props.disabled || props.loading} onPress={() => { haptic(); props.onPress(); }}
      style={({ pressed }) => [styles.button, variant === "primary" && styles.buttonPrimary, variant === "secondary" && styles.buttonSecondary, variant === "quiet" && styles.buttonQuiet, variant === "danger" && styles.buttonDanger, props.compact && styles.buttonCompact, (props.disabled || props.loading) && styles.buttonDisabled, pressed && !props.disabled && !props.loading && styles.pressed]}>
      {props.loading ? <ActivityIndicator size="small" color={variant === "primary" ? "#FFFFFF" : variant === "danger" ? C.danger : C.primary} /> : props.icon ? <Ionicons name={props.icon} size={17} color={variant === "primary" ? "#FFFFFF" : variant === "danger" ? C.danger : C.primary} /> : null}
      <Text style={[styles.buttonText, variant === "primary" && styles.buttonTextPrimary, variant === "danger" && styles.buttonTextDanger, props.compact && styles.buttonTextCompact]}>{props.label}</Text>
    </Pressable>
  );
}

function IconButton(props: { icon: keyof typeof Ionicons.glyphMap; onPress: () => void; label: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={props.label} onPress={() => { haptic(); props.onPress(); }} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
      <Ionicons name={props.icon} size={21} color={C.ink} />
    </Pressable>
  );
}
function Avatar({ initials }: { initials: string }) {
  return <View style={styles.avatar}><Text style={styles.avatarText}>{initials}</Text></View>;
}
function SectionHeading(props: { title: string; action?: string; onAction?: () => void }) {
  return <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{props.title}</Text>{props.action ? <Pressable accessibilityRole="button" onPress={props.onAction}><Text style={styles.sectionAction}>{props.action}</Text></Pressable> : null}</View>;
}
function StatusPill({ status }: { status: RequestStatus }) {
  const good = status === "completed";
  const cancelled = status === "cancelled";
  const waiting = status === "matching" || status === "awaiting_confirmation";
  const background = good ? C.primarySoft : cancelled ? C.dangerSoft : waiting ? C.amberSoft : C.blueSoft;
  const color = good ? C.primary : cancelled ? C.danger : waiting ? C.amber : C.blue;
  return <View style={[styles.statusPill, { backgroundColor: background }]}><View style={[styles.statusDot, { backgroundColor: color }]} /><Text style={[styles.statusText, { color }]}>{statusLabel(status)}</Text></View>;
}
function ServiceIcon({ service, size = 23 }: { service: Service; size?: number }) {
  return <View style={[styles.serviceIconWrap, { backgroundColor: service.background }]}><Ionicons name={service.icon as keyof typeof Ionicons.glyphMap} size={size} color={service.color} /></View>;
}
function formatNaira(amountMinor: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(amountMinor / 100);
}
function servicePriceLabel(_service: Service): string { return "Set your own budget"; }
const QUOTE_FIRST_SERVICE_IDS = new Set(["electrical", "plumbing", "moving"]);
const SERVICE_ARRIVAL_GUIDES: Record<string, string> = {
  gas: "~30 min", water: "~40 min", laundry: "Next day", cleaning: "Same day",
  electrical: "~1 hr", plumbing: "~1 hr", market: "~1 hr", parcel: "~45 min",
  moving: "Book ahead", waste: "Same day",
};
const SERVICE_PRICE_GUIDES: Record<string, { min: number; max: number; sampleLabel?: string }> = {
  gas: { min: 16000, max: 19000, sampleLabel: "12.5 kg" },
  water: { min: 2000, max: 3000, sampleLabel: "2 bottles" },
  waste: { min: 1200, max: 3000 },
  laundry: { min: 3500, max: 4500, sampleLabel: "medium" },
  cleaning: { min: 8000, max: 15000 },
  parcel: { min: 1500, max: 4000 },
};
function displayPersonName(raw?: string, fallback = "Neighbour"): string {
  const value = (raw ?? "").trim();
  if (!value || value.includes("@")) return fallback;
  const parts = value.replace(/[._-]+/g, " ").split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}
function displayPersonInitials(raw?: string, fallback = "N"): string {
  return displayPersonName(raw, fallback).split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}
function requestDetailValue(request: ServiceRequest, label: string): string {
  const source = `${request.description ?? ""}. ${request.taskTitle ?? ""}`;
  const match = source.match(new RegExp(`(?:^|[.\\n])\\s*${label}:\\s*([\\s\\S]*?)(?=\\.\\s*[A-Z][A-Za-z /]*:|$)`, "i"));
  return match?.[1]?.trim() ?? "";
}
function displayRequestTitle(request: ServiceRequest): string {
  const service = serviceFor(request.serviceId).name;
  const read = (label: string) => requestDetailValue(request, label);
  if (request.serviceId === "gas") {
    const size = read("Cylinder size");
    const quantity = read("Quantity").match(/\d+/)?.[0];
    if (size) return `${service} · ${size}${quantity ? ` × ${quantity}` : ""}`;
  }
  if (request.serviceId === "water") {
    const waterType = read("Water type");
    const container = read("Container").replace(/^Dispenser bottle\s*[·-]\s*/i, "");
    const quantity = read("Quantity").match(/\d+/)?.[0];
    const details = [waterType, container ? `${container}${quantity ? ` × ${quantity}` : ""}` : ""].filter(Boolean);
    if (details.length) return `${service} · ${details.join(" · ")}`;
  }
  if (request.serviceId === "laundry") {
    const laundry = read("Laundry service");
    const size = read("Bag size");
    if (laundry || size) return `${service}${laundry ? ` · ${laundry}` : ""}${size ? ` · ${size} bag` : ""}`;
  }
  if (request.serviceId === "cleaning") {
    const place = read("Place type");
    const clean = read("Clean type");
    if (place || clean) return `${service}${place ? ` · ${place}` : ""}${clean ? ` · ${clean}` : ""}`;
  }
  if (request.serviceId === "waste") {
    const type = read("Waste type");
    const count = read("Number of bags/items").match(/\d+/)?.[0];
    if (type || count) return `${service}${type ? ` · ${type}` : ""}${count ? ` × ${count}` : ""}`;
  }
  if (request.serviceId === "market") {
    const list = read("Shopping list");
    const firstItem = list.split(";")[0]?.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (firstItem) return `${service} · ${firstItem}${list.includes(";") ? " + more" : ""}`;
  }
  // taskTitle is historically populated from the free-text description; never surface it as a heading.
  return service;
}
function displayRequestAddress(request: ServiceRequest): string {
  const raw = (request.address ?? "").trim();
  const plusCodePattern = /\b[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/gi;
  const readable = raw.replace(plusCodePattern, "").split(",").map((part) => part.trim()).filter(Boolean).join(", ").trim();
  return readable || (request.area ?? "").trim() || "Location not available";
}
function requestScheduleLabel(request: ServiceRequest): string {
  const scheduled = request.scheduledAt ? new Date(request.scheduledAt) : null;
  if (scheduled && Number.isFinite(scheduled.getTime())) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const target = new Date(scheduled); target.setHours(0, 0, 0, 0);
    const dayOffset = Math.round((target.getTime() - today.getTime()) / 86400000);
    const dayLabel = dayOffset === 0 ? "Today" : dayOffset === 1 ? "Tomorrow" : scheduled.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" });
    return `${dayLabel} · ${scheduled.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()}`;
  }
  const preferred = (request.preferredWindow ?? "").trim();
  if (!preferred || /as soon as available|as soon as possible|\basap\b/i.test(preferred)) return "Today · As soon as possible";
  if (/^(today|tomorrow)\s*[·-]/i.test(preferred)) return preferred.replace("-", "·");
  return `Today · ${preferred}`;
}
function ScreenHeading(props: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return <View style={styles.screenHeading}><View style={{ flex: 1 }}><Text style={styles.screenTitle}>{props.title}</Text>{props.subtitle ? <Text style={styles.screenSubtitle}>{props.subtitle}</Text> : null}</View>{props.right}</View>;
}
function BackHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return <View style={styles.backHeader}><Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} style={styles.backButton}><Ionicons name="chevron-back" size={23} color={C.ink} /></Pressable><Text style={styles.backTitle}>{title}</Text><View style={styles.backRight} /></View>;
}
function EmptyState(props: { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; action?: string; onAction?: () => void }) {
  return <View style={styles.emptyState}><View style={styles.emptyIcon}><Ionicons name={props.icon} size={27} color={C.primary} /></View><Text style={styles.emptyTitle}>{props.title}</Text><Text style={styles.emptyDetail}>{props.detail}</Text>{props.action && props.onAction ? <AppButton label={props.action} onPress={props.onAction} compact /> : null}</View>;
}

function mapRemoteCustomerRequest(row: import("./src/native/api").RemoteCustomerRequest): ServiceRequest {
  return {
    id: row.id, serviceId: row.service_id, taskTitle: row.task_title, description: row.description,
    area: row.area, address: row.address_snapshot?.address ?? "", preferredWindow: row.preferred_window,
    scheduledAt: row.scheduled_at ?? undefined, requestedOn: new Date(row.created_at).toLocaleDateString(),
    status: row.status, paymentState: row.payment_state ?? "not_required", helperId: row.helper_id ?? null, helperName: row.helper_name ?? null, helperPhone: row.helper_phone ?? null, helperPhotoUrl: row.helper_photo_url ?? null, completionCode: null, customerBudgetMinor: row.customer_budget_minor ?? null, agreedPriceMinor: row.agreed_price_minor ?? null, agreedCurrency: row.agreed_currency ?? "NGN", customerLocation: undefined, trackingProgress: 0,
  };
}

function LiveHelperWorkspaceScreen(props: {
  section: "all" | "offers" | "jobs";
  work: RemoteHelperWork;
  helperName?: string;
  onRefresh: () => void;
  onAvailability: (available: boolean) => Promise<void>;
  onRespond: (offerId: string, accept: boolean) => Promise<void>;
  onOpenChat: (offerId: string) => void;
  onAdvance: (requestId: string, status: HelperJobStage) => Promise<void>;
  onConfirm: (requestId: string, code: string) => Promise<void>;
}) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const pendingActionRef = useRef(false);
  const runAction = async (key: string, action: () => Promise<void>) => {
    if (pendingActionRef.current) return;
    pendingActionRef.current = true;
    setPendingAction(key);
    try { await action(); }
    catch (error) { Alert.alert("Action not completed", error instanceof Error ? error.message : "Please try again."); }
    finally { pendingActionRef.current = false; setPendingAction(null); }
  };
  const { work, section } = props;
  const showOffers = section !== "jobs";
  const showJobs = section !== "offers";
  const nextStage = (status: RemoteHelperJob["status"]): HelperJobStage | null => {
    if (status === "assigned") return "on_the_way";
    if (status === "on_the_way") return "in_progress";
    if (status === "in_progress") return "awaiting_confirmation";
    return null;
  };
  const offerLabel = (offer: RemoteHelperOffer) => `${offer.service_name} · ${offer.area}`;
  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
    <View style={styles.homeTopRow}>
      <View style={{ flex: 1 }}><Text style={styles.eyebrow}>HELPER WORKSPACE</Text><Text style={styles.homeTitle}>Hello, {(props.helperName || "Neighbour").split(" ")[0]}</Text><Text style={styles.homeSub}>Here's what is happening with your work.</Text></View>
      <IconButton icon="refresh-outline" label="Refresh helper work" onPress={props.onRefresh} />
    </View>
    <View style={styles.helperStatusCard}>
      <View style={styles.helperStatusTop}>
        <View style={{ flex: 1 }}><Text style={styles.helperStatusTitle}>{work.availability_state === "online" ? "You're online" : work.availability_state === "busy" ? "You're at capacity" : "You're offline"}</Text><Text style={styles.helperStatusSub}>{work.availability_state === "online" ? "You can receive requests that match your approved services and area." : work.availability_state === "busy" ? "You have reached your active job limit." : "Turn on availability when you're ready to receive work."}</Text></View>
        <Switch accessibilityLabel="Live helper availability" value={work.availability_state === "online"} disabled={work.availability_state === "busy" || pendingAction !== null} onValueChange={(value) => { void runAction("availability", () => props.onAvailability(value)); }} trackColor={{ false: "#D6DDD7", true: "#A6CDB8" }} thumbColor={work.availability_state === "online" ? C.primary : "#FFFFFF"} />
      </View>
      <View style={styles.helperStats}>
        <View><Text style={styles.helperStatValue}>{work.offers.length}</Text><Text style={styles.helperStatLabel}>Open offers</Text></View><View style={styles.statDivider} />
        <View><Text style={styles.helperStatValue}>{work.jobs.length}</Text><Text style={styles.helperStatLabel}>Active jobs</Text></View>
      </View>
    </View>
    {showOffers ? <>
      <SectionHeading title="New offers" />
      {work.offers.length ? work.offers.map((offer) => <View key={offer.offer_id} style={styles.requestCard}>
        <View style={styles.requestCardTop}><ServiceIcon service={serviceFor(offer.service_id)} size={21} /><Text style={styles.smallMuted}>Expires {new Date(offer.expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text></View>
        <Text style={styles.cardTitle}>{offer.task_title}</Text><Text style={styles.cardSub}>{offerLabel(offer)}</Text><Text style={styles.cardSub}>{offer.description}</Text><Text style={styles.smallMuted}>{offer.preferred_window}{offer.scheduled_at ? ` · ${new Date(offer.scheduled_at).toLocaleString()}` : ""}</Text>
        <AppButton label="Chat with customer" icon="chatbubble-ellipses-outline" variant="secondary" compact onPress={() => props.onOpenChat(offer.offer_id)} />
        <View style={{ marginTop: 12, padding: 13, borderRadius: 14, backgroundColor: C.primarySoft, gap: 5 }}>
          <Text style={styles.sectionTitle}>{offer.current_offer_by === "helper" ? "Your counteroffer" : "Customer's opening offer"}</Text>
          <Text style={{ color: C.primary, fontSize: 22, fontWeight: "800" }}>{formatNaira(offer.current_offer_minor ?? offer.customer_budget_minor ?? 0)}</Text>
          {offer.current_offer_message ? <Text style={styles.cardSub}>{offer.current_offer_message}</Text> : null}
          {offer.current_offer_by === "helper" ? <Text style={styles.formFootnote}>Your price has been sent. The customer must accept or send a counteroffer.</Text> : <Text style={styles.formFootnote}>Accept this amount or enter the amount you would like to charge. The customer decides whether to accept.</Text>}
        </View>
        <Text style={styles.formFootnote}>{offer.current_offer_by === "helper" ? "Your counteroffer is waiting for the customer." : "Discuss the job and send a different price in the private chat."}</Text>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
          <View style={{ flex: 1 }}><AppButton label="Decline" variant="secondary" loading={pendingAction === `offer:${offer.offer_id}:decline`} disabled={pendingAction !== null} onPress={() => { void runAction(`offer:${offer.offer_id}:decline`, () => props.onRespond(offer.offer_id, false)); }} /></View>
          <View style={{ flex: 1 }}><AppButton label="Open chat" icon="chatbubble-ellipses-outline" loading={pendingAction === `offer:${offer.offer_id}:chat`} disabled={pendingAction !== null} onPress={() => { props.onOpenChat(offer.offer_id); }} /></View>
        </View>
        <Text style={styles.formFootnote}>The exact service address is shared only after both sides agree on the price and the job is assigned.</Text>
      </View>) : <EmptyState icon="mail-open-outline" title="No open offers" detail="New requests will appear here only when they match your verified services and neighbourhood." />}
    </> : null}
    {showJobs ? <>
      <SectionHeading title="Assigned jobs" />
      {work.jobs.length ? work.jobs.map((job) => {
        const next = nextStage(job.status);
        return <View key={job.assignment_id} style={styles.requestCard}>
          <View style={styles.requestCardTop}><ServiceIcon service={serviceFor(job.service_id)} size={21} /><Text style={styles.smallMuted}>{job.status.replaceAll("_", " ").toUpperCase()}</Text></View>
          <Text style={styles.cardTitle}>{job.task_title}</Text><Text style={styles.cardSub}>{job.service_name} · {job.area}</Text>{job.agreed_price_minor != null ? <View style={{ padding: 11, borderRadius: 12, backgroundColor: C.primarySoft, marginVertical: 7 }}><Text style={styles.smallMuted}>AGREED SERVICE PRICE</Text><Text style={{ fontSize: 19, fontWeight: "800", color: C.primary }}>{formatNaira(job.agreed_price_minor)}</Text></View> : null}<Text style={styles.cardSub}>{job.address_snapshot.address ?? "Customer address unavailable"}</Text>
          {job.address_snapshot.address ? <AppButton label="Directions to customer" icon="navigate-outline" variant="secondary" compact onPress={() => { const destination = job.address_snapshot.address?.trim(); if (!destination) return; void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`).catch(() => Alert.alert("Directions unavailable", "Your phone could not open a maps app. You can use the address shown above.")); }} /> : null}
          {job.customer_name ? <View style={{ marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: C.surfaceMuted, gap: 5 }}>
            <Text style={styles.sectionTitle}>Customer contact</Text>
            <Text style={styles.cardTitle}>{job.customer_name}</Text>
            {job.customer_phone ? <AppButton label="Call customer" icon="call-outline" compact variant="secondary" onPress={() => { void Linking.openURL("tel:" + job.customer_phone).catch(() => Alert.alert("Call unavailable", "Your phone could not open the dialler.")); }} /> : <Text style={styles.smallMuted}>No phone number was provided by the customer.</Text>}
          </View> : null}<Text style={styles.cardSub}>{job.description}</Text><Text style={styles.smallMuted}>{job.preferred_window}{job.scheduled_at ? ` · ${new Date(job.scheduled_at).toLocaleString()}` : ""}</Text>
          {next ? <AppButton label={next === "on_the_way" ? "I'm on my way" : next === "in_progress" ? "Start job" : "Mark work ready"} icon="arrow-forward" loading={pendingAction === `job:${job.request_id}`} disabled={pendingAction !== null} onPress={() => { void runAction(`job:${job.request_id}`, () => props.onAdvance(job.request_id, next)); }} /> : null}
          {job.status === "awaiting_confirmation" ? <View style={{ marginTop: 10, gap: 8 }}>
            <Text style={styles.sectionTitle}>Customer completion code</Text><Text style={styles.cardSub}>Ask the customer to open their app and share the six-digit code. Do not mark the work complete without the code.</Text>
            <TextInput accessibilityLabel="Customer six-digit completion code" value={codes[job.request_id] ?? ""} onChangeText={(value) => setCodes((previous) => ({ ...previous, [job.request_id]: value.replace(/[^0-9]/g, "").slice(0, 6) }))} keyboardType="number-pad" maxLength={6} placeholder="Enter 6-digit code" placeholderTextColor={C.subtle} style={styles.textInput} />
            <AppButton label="Confirm completion" icon="shield-checkmark-outline" loading={pendingAction === `complete:${job.request_id}`} disabled={pendingAction !== null || (codes[job.request_id] ?? "").length !== 6} onPress={() => { void runAction(`complete:${job.request_id}`, () => props.onConfirm(job.request_id, codes[job.request_id] ?? "")); }} />
          </View> : null}
        </View>;
      }) : <EmptyState icon="briefcase-outline" title="No active jobs" detail="An accepted offer will appear here with the customer's service address." />}
    </> : null}
    <Text style={styles.formFootnote}>Last refreshed {new Date(work.generated_at).toLocaleTimeString()} · Job changes are validated and recorded by the server.</Text>
  </ScrollView>;
}

function HelperPhoneVerificationScreen(props: { phone: string; onBack: () => void; onVerified: () => void }) {
  const [phone, setPhone] = useState(props.phone);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const sendCode = async () => {
    if (!/^\+[1-9]\d{7,14}$/.test(phone.trim())) { Alert.alert("Check phone number", "Use an international number with country code, such as +234..."); return; }
    setSending(true);
    try { await startHelperPhoneVerification(phone.trim()); setSent(true); Alert.alert("Code sent", "Enter the six-digit SMS code sent to your phone."); }
    catch (error) { Alert.alert("SMS verification unavailable", error instanceof Error ? error.message : "Supabase phone verification is not configured yet. The SMS provider must be enabled first."); }
    finally { setSending(false); }
  };
  const verifyCode = async () => {
    if (!/^\d{6}$/.test(code.trim())) { Alert.alert("Enter the code", "Enter the six-digit code from your SMS."); return; }
    setVerifying(true);
    try { await confirmHelperPhoneVerification(phone.trim(), code.trim()); Alert.alert("Phone verified", "Your helper profile now records this phone as verified."); props.onVerified(); }
    catch (error) { Alert.alert("Phone not verified", error instanceof Error ? error.message : "The code could not be confirmed."); }
    finally { setVerifying(false); }
  };
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Verify phone number" onBack={props.onBack} />
    <ScrollView contentContainerStyle={styles.subPageContent} keyboardShouldPersistTaps="handled">
      <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 12 }}><Ionicons name="phone-portrait-outline" size={29} color={C.primary} /></View>
      <Text style={styles.formTitle}>Confirm your phone number.</Text>
      <Text style={styles.formSubtitle}>A helper must verify their phone before going online or receiving customer requests. The number must match the one on the helper application.</Text>
      <Text style={styles.inputLabel}>Phone number (international format)</Text>
      <TextInput accessibilityLabel="Phone number" value={phone} onChangeText={(value) => { setPhone(value); if (sent) { setSent(false); setCode(""); } }} keyboardType="phone-pad" autoCapitalize="none" style={styles.textInput} placeholder="+2348012345678" placeholderTextColor={C.subtle} />
      <AppButton label={sent ? "Resend SMS code" : "Send SMS code"} icon="send-outline" loading={sending} onPress={() => { void sendCode(); }} />
      {sent ? <>
        <Text style={styles.inputLabel}>Six-digit verification code</Text>
        <TextInput accessibilityLabel="SMS verification code" value={code} onChangeText={(value) => setCode(value.replace(/[^0-9]/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} style={styles.textInput} placeholder="000000" placeholderTextColor={C.subtle} />
        <AppButton label="Verify phone" icon="shield-checkmark-outline" loading={verifying} disabled={code.length !== 6} onPress={() => { void verifyCode(); }} />
      </> : null}
      <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>SMS sending is controlled by Supabase Auth. A Twilio SMS/Verify provider must be configured in the Supabase Auth settings before a real SMS can be sent. A successful code is matched against your helper application before the database marks your phone verified.</Text></View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function OperationsReviewDashboardScreen(props: {
  queue: RemoteReviewQueue | null;
  loading: boolean;
  error: string;
  onBack: () => void;
  onRefresh: () => void;
  onOpenEvidence: (evidenceId: string) => void;
  onReviewEvidence: (evidenceId: string, decision: "accepted" | "rejected") => void;
  onDecideApplication: (applicationId: string, decision: "approved" | "rejected" | "more_information_required") => void;
  onOpenAdmin: () => void;
}) {
  const applications = props.queue?.applications ?? [];
  const requiredKinds = ["profile_photo", "identity_front", "identity_back"];
  const evidenceLabel = (evidence: RemoteReviewEvidence) => `${evidence.kind.replaceAll("_", " ")} · ${evidence.scan_state} · ${evidence.review_state}`;
  return <View style={styles.flex}>
    <BackHeader title="Verification operations" onBack={props.onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.opsPreviewBanner}><View style={styles.opsPreviewTag}><Ionicons name="shield-checkmark-outline" size={13} color="#FFFFFF" /><Text style={styles.opsPreviewTagText}>ROLE-PROTECTED WORKSPACE</Text></View><Text style={styles.opsPreviewTitle}>Helper verification</Text><Text style={styles.opsPreviewSub}>Live applications and evidence status from Supabase. Access is checked on the server.</Text></View>
      <AppButton label="Open service & support administration" icon="settings-outline" variant="secondary" onPress={props.onOpenAdmin} />
      <AppButton label="Refresh review queue" icon="refresh-outline" variant="secondary" loading={props.loading} onPress={props.onRefresh} />
      {props.error ? <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.danger} /><Text style={styles.noticeText}>{props.error}</Text></View> : null}
      {props.queue ? <View style={styles.infoStrip}><Ionicons name="time-outline" size={17} color={C.primary} /><Text style={styles.infoStripText}>{applications.length} applications waiting · refreshed {new Date(props.queue.generated_at).toLocaleTimeString()}</Text></View> : null}
      {props.loading && !props.queue ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading protected review queue…</Text></View> : null}
      {!props.loading && !props.error && props.queue && !applications.length ? <EmptyState icon="checkmark-done-outline" title="No applications awaiting review" detail="New helper applications will appear here after secure submission." /> : null}
      {applications.map((application) => {
        const requiredAccepted = requiredKinds.every((kind) => application.evidence.some((item) => item.kind === kind && item.scan_state === "clean" && item.review_state === "accepted"));
        return <View key={application.id} style={styles.opsSectionCard}>
          <Text style={styles.opsCardTitle}>{application.full_name}</Text>
          <Text style={styles.opsCardDetail}>{application.email} · {application.phone_e164 ?? "No phone number"}</Text>
          <Text style={styles.opsCardDetail}>Status: {application.status.replaceAll("_", " ")} · {application.availability_preference ? "Available" : "Not currently available"}</Text>
          <Text style={styles.opsCardDetail}>Services: {application.services.map((item) => item.name).join(" · ") || "None"}</Text>
          <Text style={styles.opsCardDetail}>Areas: {application.areas.join(" · ") || "None"}</Text>
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 10 }} />
          <Text style={styles.sectionTitle}>Verification evidence</Text>
          {application.evidence.length ? application.evidence.map((evidence) => <View key={evidence.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, marginTop: 8, gap: 5 }}>
            <Text style={styles.cardTitle}>{evidenceLabel(evidence)}</Text>
            <Text style={styles.smallMuted}>{evidence.mime_type} · {(evidence.byte_size / 1024).toFixed(0)} KB · {new Date(evidence.created_at).toLocaleDateString()}</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><AppButton label="Open file" compact variant="secondary" disabled={evidence.scan_state !== "clean" || evidence.review_state !== "pending"} onPress={() => props.onOpenEvidence(evidence.id)} /></View>
              <View style={{ flex: 1 }}><AppButton label="Accept" compact disabled={evidence.scan_state !== "clean" || evidence.review_state !== "pending"} onPress={() => props.onReviewEvidence(evidence.id, "accepted")} /></View>
              <View style={{ flex: 1 }}><AppButton label="Reject" compact variant="danger" disabled={evidence.scan_state !== "clean" || evidence.review_state !== "pending"} onPress={() => props.onReviewEvidence(evidence.id, "rejected")} /></View>
            </View>
            {evidence.scan_state === "quarantined" ? <Text style={styles.formFootnote}>Locked: waiting for malware scanner clearance.</Text> : null}
          </View>) : <Text style={styles.cardSub}>No verification documents uploaded.</Text>}
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 10 }} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}><AppButton label="More info" compact variant="secondary" onPress={() => props.onDecideApplication(application.id, "more_information_required")} /></View>
            <View style={{ flex: 1 }}><AppButton label="Reject application" compact variant="danger" onPress={() => props.onDecideApplication(application.id, "rejected")} /></View>
            <View style={{ flex: 1 }}><AppButton label="Approve" compact disabled={!requiredAccepted} onPress={() => props.onDecideApplication(application.id, "approved")} /></View>
          </View>
          {!requiredAccepted ? <Text style={styles.formFootnote}>Approval stays locked until profile photo and both ID sides are scan-clean and accepted.</Text> : null}
        </View>;
      })}
    </ScrollView>
  </View>;
}

function NativeApp() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<AppState>(INITIAL_STATE);
  const [loaded, setLoaded] = useState(false);
  const [backendConnection, setBackendConnection] = useState<{ status: "checking" | "connected" | "offline"; serviceCount: number; areaCount: number }>({ status: "checking", serviceCount: 0, areaCount: 0 });
  const [view, setView] = useState<ViewId>("home");
  const [returnTab, setReturnTab] = useState<ViewId>("home");
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [trackingRequestId, setTrackingRequestId] = useState<string | null>(null);
  const screenOpacity = useRef(new Animated.Value(1)).current;
  const screenTranslate = useRef(new Animated.Value(0)).current;
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);
  const [reviewingRequest, setReviewingRequest] = useState<ServiceRequest | null>(null);
  const [reportingRequest, setReportingRequest] = useState<ServiceRequest | null>(null);
  const [operationsSection, setOperationsSection] = useState<"overview" | "requests" | "helpers" | "issues">("overview");
  const [requestFilter, setRequestFilter] = useState<"active" | "completed" | "cancelled">("active");
  const [activitySection, setActivitySection] = useState<"requests" | "routines">("requests");
  const [serviceSearch, setServiceSearch] = useState("");
  const [catalogueQuery, setCatalogueQuery] = useState("");
  const [catalogueCategory, setCatalogueCategory] = useState<"All" | "Home" | "Repairs" | "Errands">("All");
  const [routineHintDismissed, setRoutineHintDismissed] = useState(false);
  const [remoteHelperWork, setRemoteHelperWork] = useState<RemoteHelperWork | null>(null);
  const [priceNegotiations, setPriceNegotiations] = useState<Record<string, RemotePriceNegotiation>>({});
  const [priceNegotiationLoading, setPriceNegotiationLoading] = useState(false);
  const [requestChats, setRequestChats] = useState<RemoteRequestChat[]>([]);
  const [requestChatsLoading, setRequestChatsLoading] = useState(false);
  const [activeRequestChat, setActiveRequestChat] = useState<RemoteRequestChat | null>(null);
  const [requestChatReturnView, setRequestChatReturnView] = useState<ViewId>("inbox");
  const [activeRequestChatMessages, setActiveRequestChatMessages] = useState<RemoteRequestChatMessage[]>([]);
  const [requestChatLoading, setRequestChatLoading] = useState(false);
  const [requestChatSending, setRequestChatSending] = useState(false);
  const [helperSessionStatus, setHelperSessionStatus] = useState<"unknown" | "signed_out" | "loading" | "ready" | "blocked">("unknown");
  const [helperSessionMessage, setHelperSessionMessage] = useState("");
  const [completionCodes, setCompletionCodes] = useState<Record<string, { code: string; expiresAt: string }>>({});
  const [completionCodeLoading, setCompletionCodeLoading] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<RemoteReviewQueue | null>(null);
  const [reviewQueueLoading, setReviewQueueLoading] = useState(false);
  const [reviewQueueError, setReviewQueueError] = useState("");
  const [remoteNotifications, setRemoteNotifications] = useState<RemoteNotification[]>([]);
  const [remoteSupportMessages, setRemoteSupportMessages] = useState<RemoteSupportMessage[]>([]);
  const [activeSupportCaseId, setActiveSupportCaseId] = useState<string | null>(null);
  const [messageFilter, setMessageFilter] = useState<"all" | "chats" | "support">("all");
  const [supportTopicDraft, setSupportTopicDraft] = useState("");
  const [currentAuthUserId, setCurrentAuthUserId] = useState<string | null>(null);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const expoPushTokenRef = useRef<string | null>(null);

  const currentHelper = state.helperProfile ?? HELPERS.find((item) => item.id === CURRENT_HELPER_ID) ?? HELPERS[0];
  const selectedRequest = state.requests.find((item) => item.id === selectedRequestId) ?? null;
  const currentHelperJobs = state.requests.filter((item) => item.helperId === currentHelper.id && !["completed", "cancelled"].includes(item.status)).length;
  const eligibleRequests = useMemo(() => state.requests.filter((request) =>
    request.status === "matching" && !state.declinedRequestIds.includes(request.id)
    && helperCanReceiveRequest({ ...currentHelper, available: state.helperOnline }, request, currentHelperJobs)
    && helperScheduleAllowsRequest(state.helperAvailabilitySchedule, request)
  ), [state.requests, state.declinedRequestIds, state.helperOnline, state.helperAvailabilitySchedule, currentHelper, currentHelperJobs]);

  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      let restoredState = INITIAL_STATE;
      try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (saved) {
          try {
            const restored = JSON.parse(saved) as Partial<AppState>;
            restoredState = { ...INITIAL_STATE, ...restored, requests: (restored.requests ?? INITIAL_STATE.requests).map((request) => ({ ...request, locationSharingActive: false })) };
          } catch { restoredState = INITIAL_STATE; }
        }
        const authProfile = await getCurrentAuthProfile();
        if (authProfile) {
          restoredState = {
            ...restoredState, entryCompleted: true, hasLocalCustomerProfile: true, mode: "customer",
            customerName: authProfile.name || restoredState.customerName,
            email: authProfile.email || restoredState.email,
            phone: authProfile.phone || restoredState.phone,
            area: authProfile.area || restoredState.area,
            savedAddresses: authProfile.address && !restoredState.savedAddresses.includes(authProfile.address)
              ? [authProfile.address, ...restoredState.savedAddresses] : restoredState.savedAddresses,
          };
          setCurrentAuthUserId(authProfile.id);
          try {
            const remoteRequests = await getCustomerRequests();
            restoredState = { ...restoredState, requests: remoteRequests.map(mapRemoteCustomerRequest) };
          } catch (error) {
            console.warn("Could not refresh saved customer requests", error);
          }
          try {
            const remoteApplication = await getMyHelperApplication();
            if (remoteApplication) {
              const evidence = await getMyHelperEvidence();
              restoredState = { ...restoredState, helperApplication: mapRemoteHelperApplication(remoteApplication, authProfile.email, evidence) };
            }
          } catch (error) {
            console.warn("Could not refresh helper application", error);
          }
          try {
            const workflows = await getMyCustomerWorkflows();
            const remoteRoutines: Routine[] = workflows.routines.map((item) => ({
              id: item.id, serviceId: item.service_id, title: item.title, address: item.address ?? "",
              frequency: item.frequency as Routine["frequency"], nextDate: new Date(item.next_run_at).toLocaleDateString("en-NG"),
              scheduledAt: item.next_run_at, active: item.status === "active",
            }));
            const remoteReviews: ServiceReview[] = workflows.reviews.map((item) => ({
              id: item.id, requestId: item.request_id, helperId: item.helper_id, rating: item.rating,
              comment: item.comment ?? "", submittedAt: item.created_at,
            }));
            const remoteCases: SupportCase[] = workflows.support_cases.map((item) => ({
              id: item.id, requestId: item.request_id ?? "", category: item.category,
              description: workflows.support_messages.filter((message) => message.case_id === item.id && message.author_id === authProfile.id).map((message) => message.body).join("\n"),
              status: item.status, createdAt: item.created_at,
            }));
            restoredState = { ...restoredState, routines: remoteRoutines, reviews: remoteReviews, supportCases: remoteCases,
              notificationPreferences: { requestUpdates: workflows.notification_preferences.request_updates, routineReminders: workflows.notification_preferences.routine_reminders, communityNews: workflows.notification_preferences.community_news, smsRequestUpdates: workflows.notification_preferences.sms_request_updates ?? false, smsRoutineReminders: workflows.notification_preferences.sms_routine_reminders ?? false } };
            setRemoteSupportMessages(workflows.support_messages);
          } catch (error) {
            console.warn("Could not refresh customer workflows", error);
          }
        }
      } catch {
        // Keep the local preview available if storage or Auth is temporarily unavailable.
      } finally {
        if (mounted) { setState(restoredState); setLoaded(true); }
      }
    };
    void hydrate();
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (!loaded) return;
    let mounted = true;
    let unsubscribe: () => void = () => {};
    const connectNotifications = async () => {
      setNotificationsLoading(true);
      try {
        const profile = await getCurrentAuthProfile();
        if (!profile) { if (mounted) setRemoteNotifications([]); return; }
        const items = await getMyNotifications();
        if (!mounted) return;
        setRemoteNotifications(items);
        unsubscribe = subscribeToMyNotifications(profile.id, (notification) => {
          if (!mounted) return;
          setRemoteNotifications((previous) => [notification, ...previous.filter((item) => item.id !== notification.id)].slice(0, 100));
        });
      } catch (error) {
        console.warn("Could not load live notifications", error);
        if (mounted) setRemoteNotifications([]);
      } finally { if (mounted) setNotificationsLoading(false); }
    };
    void connectNotifications();
    return () => { mounted = false; unsubscribe(); };
  }, [loaded, state.entryCompleted, state.email]);

  useEffect(() => {
    if (!loaded) return;
    let mounted = true;
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(() => {
      if (mounted) setView("notifications");
    });
    const registerDevice = async () => {
      if (Platform.OS !== "android" && Platform.OS !== "ios") return;
      try {
        const profile = await getCurrentAuthProfile();
        if (!profile || !mounted) return;
        if (Platform.OS === "android") {
          await Notifications.setNotificationChannelAsync("service-updates", {
            name: "Service updates",
            importance: Notifications.AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: "#0F5B45",
          });
        }
        let permission = await Notifications.getPermissionsAsync();
        if (permission.status !== "granted") permission = await Notifications.requestPermissionsAsync();
        if (permission.status !== "granted" || !mounted) return;
        const tokenResult = await Notifications.getExpoPushTokenAsync({
          projectId: "e669ad57-4d8b-476e-80f1-db6e303d0525",
        });
        if (!mounted) return;
        const platform = Platform.OS === "ios" ? "ios" : "android";
        await registerExpoPushToken(tokenResult.data, platform);
        if (mounted) expoPushTokenRef.current = tokenResult.data;
      } catch (error) {
        console.warn("Push notifications could not be registered on this device", error);
      }
    };
    void registerDevice();
    return () => {
      mounted = false;
      responseSubscription.remove();
    };
  }, [loaded, state.entryCompleted, state.email]);

  useEffect(() => {
    if (view !== "helper-schedule" || state.mode !== "helper" || !currentAuthUserId) return;
    let active = true;
    void getHelperAvailabilitySchedule().then((schedule) => {
      if (active) setState((previous) => ({ ...previous, helperAvailabilitySchedule: schedule }));
    }).catch((error) => {
      if (active) Alert.alert("Working hours unavailable", error instanceof Error ? error.message : "Your saved working hours could not be loaded.");
    });
    return () => { active = false; };
  }, [view, state.mode, currentAuthUserId]);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => undefined);
  }, [state, loaded]);

  useEffect(() => {
    let mounted = true;
    getBackendSnapshot().then((snapshot) => {
      if (mounted) {
        applyRemoteCatalogue(snapshot.services, snapshot.areas.map((area) => area.name));
        setBackendConnection({ status: "connected", serviceCount: snapshot.services.length, areaCount: snapshot.areas.length });
      }
    }).catch(() => {
      if (mounted) setBackendConnection({ status: "offline", serviceCount: 0, areaCount: 0 });
    });
    return () => { mounted = false; };
  }, []);
  const refreshLiveHelperWork = async () => {
    setHelperSessionStatus("loading");
    try {
      const profile = await getCurrentAuthProfile();
      if (!profile) { setRemoteHelperWork(null); setHelperSessionStatus("signed_out"); setHelperSessionMessage(""); return; }
      const work = await getHelperWork();
      setRemoteHelperWork(work); setHelperSessionStatus("ready"); setHelperSessionMessage("");
    } catch (error) {
      setRemoteHelperWork(null); setHelperSessionStatus("blocked");
      setHelperSessionMessage(error instanceof Error ? error.message : "This account cannot access live helper jobs yet.");
    }
  };
  useEffect(() => {
    if (state.mode !== "helper" || helperSessionStatus !== "ready"
      || remoteHelperWork?.availability_state !== "online" || !currentAuthUserId) return;

    let disposed = false;
    let starting = false;
    let watcher: Location.LocationSubscription | null = null;
    const stopWatcher = () => {
      watcher?.remove();
      watcher = null;
    };
    const startWatcher = async () => {
      if (disposed || starting || watcher || NativeAppState.currentState !== "active") return;
      starting = true;
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (permission.status !== "granted" || disposed) return;
        const nextWatcher = await Location.watchPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 60_000,
          distanceInterval: 25,
        }, (position) => {
          void sendHelperLocationHeartbeat({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          }).catch((error) => {
            console.warn("Helper location heartbeat could not be sent", error);
          });
        });
        if (disposed || NativeAppState.currentState !== "active") nextWatcher.remove();
        else watcher = nextWatcher;
      } catch (error) {
        console.warn("Helper location updates are unavailable", error);
      } finally {
        starting = false;
      }
    };

    const appStateSubscription = NativeAppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void startWatcher();
      else stopWatcher();
    });
    void startWatcher();
    return () => {
      disposed = true;
      stopWatcher();
      appStateSubscription.remove();
    };
  }, [state.mode, helperSessionStatus, remoteHelperWork?.availability_state, currentAuthUserId]);

  const refreshPriceNegotiation = async (requestId: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) return;
    setPriceNegotiationLoading(true);
    try {
      const result = await getRequestPriceNegotiation(requestId);
      setPriceNegotiations((previous) => ({ ...previous, [requestId]: result }));
      try {
        const rows = await getCustomerRequests();
        const latest = rows.find((row) => row.id === requestId);
        if (latest) patchRequest(requestId, mapRemoteCustomerRequest(latest));
      } catch { /* Keep the negotiation data visible even if the separate request refresh is unavailable. */ }
    } catch (error) {
      Alert.alert("Price offers unavailable", error instanceof Error ? error.message : "Please refresh this request.");
    } finally { setPriceNegotiationLoading(false); }
  };
  const refreshRequestChats = async () => {
    setRequestChatsLoading(true);
    try { setRequestChats(await getMyRequestChats()); }
    catch (error) { Alert.alert("Chats unavailable", error instanceof Error ? error.message : "Your conversations could not be loaded."); }
    finally { setRequestChatsLoading(false); }
  };
  const openRequestChat = async (requestOfferId: string) => {
    setRequestChatReturnView(view);
    setRequestChatLoading(true);
    setActiveRequestChat(null);
    setActiveRequestChatMessages([]);
    setView("request-chat");
    try {
      const thread = await getRequestChat(requestOfferId);
      setActiveRequestChat(thread.chat);
      setActiveRequestChatMessages(thread.messages);
      void refreshRequestChats();
    } catch (error) {
      setView(view);
      Alert.alert("Chat could not be opened", error instanceof Error ? error.message : "Please refresh your messages and try again.");
    } finally { setRequestChatLoading(false); }
  };
  const refreshActiveRequestChat = async () => {
    if (!activeRequestChat?.request_offer_id) return;
    try {
      const thread = await getRequestChat(activeRequestChat.request_offer_id);
      setActiveRequestChat(thread.chat);
      setActiveRequestChatMessages(thread.messages);
      void refreshRequestChats();
    } catch (error) { Alert.alert("Chat refresh failed", error instanceof Error ? error.message : "Please try again."); }
  };
  const sendRequestChatText = async (message: string) => {
    if (!activeRequestChat || requestChatSending) return;
    setRequestChatSending(true);
    try {
      const saved = await sendRequestChatMessage(activeRequestChat.chat_id,message);
      setActiveRequestChatMessages((previous) => previous.some((item) => item.id === saved.id) ? previous : [...previous,saved]);
      void refreshRequestChats();
    } catch (error) { Alert.alert("Message not sent", error instanceof Error ? error.message : "Please try again."); throw error; }
    finally { setRequestChatSending(false); }
  };
  const acceptPriceForCustomerRequest = async (requestId: string, requestOfferId: string) => {
    await acceptNegotiatedPrice(requestOfferId);
    const rows = await getCustomerRequests();
    const latest = rows.find((row) => row.id === requestId);
    if (latest) patchRequest(latest.id, mapRemoteCustomerRequest(latest));
    await refreshPriceNegotiation(requestId);
    void refreshRequestChats();
    Alert.alert("Price agreed", "The agreed price is now locked. No payment is due until the service is completed and you confirm it.");
  };
  const counterPriceForCustomerRequest = async (requestId: string, requestOfferId: string, amountMinor: number) => {
    await sendPriceCounterOffer(requestOfferId, amountMinor);
    await refreshPriceNegotiation(requestId);
    void refreshRequestChats();
  };
  const acceptPriceInChat = async () => {
    if (!activeRequestChat) return;
    await acceptNegotiatedPrice(activeRequestChat.request_offer_id);
    if (state.mode === "customer") {
      const rows = await getCustomerRequests();
      const latest = rows.find((row) => row.id === activeRequestChat.request_id);
      if (latest) patchRequest(latest.id, mapRemoteCustomerRequest(latest));
    } else {
      await refreshLiveHelperWork();
    }
    await refreshActiveRequestChat();
    Alert.alert("Price agreed", "The agreed price is now locked. No payment is due until the service is completed and you confirm it.");
  };
  const counterPriceInChat = async (amountMinor: number) => {
    if (!activeRequestChat) return;
    await sendPriceCounterOffer(activeRequestChat.request_offer_id,amountMinor);
    await refreshActiveRequestChat();
  };

  useEffect(() => {
    if (view === "inbox") void refreshRequestChats();
  }, [view, state.mode]);
  useEffect(() => {
    if (view === "request-detail" && state.mode === "customer" && selectedRequestId && /^[0-9a-f-]{36}$/i.test(selectedRequestId)) {
      void refreshPriceNegotiation(selectedRequestId);
      void refreshRequestChats();
    }
  }, [view, state.mode, selectedRequestId]);
  useEffect(() => {
    if (!loaded || state.mode !== "helper") return;
    let mounted = true;
    const load = async () => {
      setHelperSessionStatus("loading");
      try {
        const profile = await getCurrentAuthProfile();
        if (!mounted) return;
        if (!profile) { setRemoteHelperWork(null); setHelperSessionStatus("signed_out"); setHelperSessionMessage(""); return; }
        const work = await getHelperWork();
        if (mounted) { setRemoteHelperWork(work); setHelperSessionStatus("ready"); setHelperSessionMessage(""); }
      } catch (error) {
        if (mounted) { setRemoteHelperWork(null); setHelperSessionStatus("blocked"); setHelperSessionMessage(error instanceof Error ? error.message : "Live helper access is not available."); }
      }
    };
    void load();
    return () => { mounted = false; };
  }, [loaded, state.mode]);

  useEffect(() => {
    let mounted = true;
    const finishConfirmation = async (url: string) => {
      try {
        const profile = await handleAuthRedirect(url);
        if (!mounted || !profile) return;
        activateCustomerAccount(profile);
      } catch (error) {
        if (mounted) Alert.alert("Email confirmation failed", error instanceof Error ? error.message : "Please try signing in again.");
      }
    };
    Linking.getInitialURL().then((url) => { if (url) void finishConfirmation(url); }).catch(() => undefined);
    const subscription = Linking.addEventListener("url", ({ url }) => { void finishConfirmation(url); });
    return () => { mounted = false; subscription.remove(); };
  }, []);


  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => { if (mounted) setReduceMotion(enabled); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      screenOpacity.setValue(1);
      screenTranslate.setValue(0);
      return;
    }
    screenOpacity.setValue(0);
    screenTranslate.setValue(8);
    const animation = Animated.parallel([
      Animated.timing(screenOpacity, { toValue: 1, duration: 190, useNativeDriver: true }),
      Animated.timing(screenTranslate, { toValue: 0, duration: 190, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [view, screenOpacity, screenTranslate, reduceMotion]);

  const goBack = () => setView(returnTab);
  const openSupport = () => {
    setReturnTab(view);
    setView("inbox");
  };
  const openAdminWorkspace = () => {
    setView("admin-services");
  };
  const callOfficialSupport = async () => {
    try {
      const contact = await getSupportContact();
      if (!contact.phone_e164) {
        Alert.alert("Call support is not configured", "The official customer-support phone number has not been saved yet. You can still contact the team through the in-app support inbox.", [
          { text: "Cancel", style: "cancel" }, { text: "Open support inbox", onPress: openSupport },
        ]);
        return;
      }
      await Linking.openURL(`tel:${contact.phone_e164}`);
    } catch (error) {
      Alert.alert("Call unavailable", error instanceof Error ? error.message : "Your device could not open the phone dialler. You can still use the in-app support inbox.", [
        { text: "OK" }, { text: "Open support inbox", onPress: openSupport },
      ]);
    }
  };
  const startCompose = (serviceId: string | null) => {
    setReturnTab(view === "all-services" ? "all-services" : view === "routines" ? "requests" : ["home", "requests", "inbox", "jobs", "earnings", "you"].includes(view) ? view as TabId : "home");
    if (!serviceId) {
      setCatalogueQuery("");
      setCatalogueCategory("All");
      setView("all-services");
      return;
    }
    setSelectedServiceId(serviceId);
    setView("compose");
  };
  const openDetail = (request: ServiceRequest, tab?: ViewId) => {
    setSelectedRequestId(request.id);
    setReturnTab(tab ?? (state.mode === "helper" ? "jobs" : "requests"));
    setView("request-detail");
  };
  function activateCustomerAccount(profile: { name: string; email: string; phone: string; area: string; address: string }) {
    // A real account must never inherit the sample jobs shown in Explore preview.
    setCurrentAuthUserId(null);
    setState((previous) => ({
      ...previous, entryCompleted: true, hasLocalCustomerProfile: true, mode: "customer",
      customerName: profile.name || "Neighbour",
      email: profile.email || "",
      phone: profile.phone || "",
      area: profile.area || "",
      savedAddresses: profile.address ? [profile.address] : [],
      requests: [], routines: [], reviews: [], supportCases: [], messages: [],
    }));
    setReturnTab("home");
    setView("home");
    void (async () => {
      let signedInUserId: string | null = null;
      try {
        const authProfile = await getCurrentAuthProfile();
        signedInUserId = authProfile?.id ?? null;
        if (signedInUserId) setCurrentAuthUserId(signedInUserId);
        const remoteRequests = await getCustomerRequests();
        setState((previous) => ({ ...previous, requests: remoteRequests.map(mapRemoteCustomerRequest) }));
      } catch (error) {
        console.warn("Customer requests could not be refreshed after sign-in", error);
      }
      try {
        const workflows = await getMyCustomerWorkflows();
        const routines: Routine[] = workflows.routines.map((item) => ({
          id: item.id, serviceId: item.service_id, title: item.title, address: item.address ?? "",
          frequency: item.frequency as Routine["frequency"], nextDate: new Date(item.next_run_at).toLocaleDateString("en-NG"),
          scheduledAt: item.next_run_at, active: item.status === "active",
        }));
        const reviews: ServiceReview[] = workflows.reviews.map((item) => ({
          id: item.id, requestId: item.request_id, helperId: item.helper_id, rating: item.rating,
          comment: item.comment ?? "", submittedAt: item.created_at,
        }));
        const supportCases: SupportCase[] = workflows.support_cases.map((item) => ({
          id: item.id, requestId: item.request_id ?? "", category: item.category,
          description: workflows.support_messages.filter((message) => message.case_id === item.id && message.author_id === signedInUserId).map((message) => message.body).join("\n"),
          status: item.status, createdAt: item.created_at,
        }));
        setState((previous) => ({ ...previous, routines, reviews, supportCases,
          notificationPreferences: {
            requestUpdates: workflows.notification_preferences.request_updates,
            routineReminders: workflows.notification_preferences.routine_reminders,
            communityNews: workflows.notification_preferences.community_news,
            smsRequestUpdates: workflows.notification_preferences.sms_request_updates ?? false,
            smsRoutineReminders: workflows.notification_preferences.sms_routine_reminders ?? false,
          },
        }));
        setRemoteSupportMessages(workflows.support_messages);
      } catch (error) {
        console.warn("Customer preferences could not be refreshed after sign-in", error);
      }
    })();
  }
  const completeCustomerAccess = async (profile: CustomerEntryProfile, password: string, intent: "login" | "signup") => {
    if (intent === "signup") {
      const result = await signUpCustomer(profile, password);
      if (result.verificationRequired || !result.profile) return { verificationRequired: true };
      activateCustomerAccount(result.profile);
      return { verificationRequired: false };
    }
    const authenticated = await signInCustomer(profile.email, password);
    activateCustomerAccount(authenticated);
    return { verificationRequired: false };
  };
  const exploreCustomerDemo = () => {
    setState((previous) => ({
      ...previous,
      entryCompleted: true,
      hasLocalCustomerProfile: true,
      mode: "customer",
      customerName: previous.helperApplication?.fullName ?? previous.customerName,
      email: previous.helperApplication?.email ?? previous.email,
      phone: previous.helperApplication?.phone ?? previous.phone,
    }));
    setReturnTab("home");
    setView("home");
  };
  const previewApprovedHelperDemo = () => {
    setState((previous) => ({ ...previous, entryCompleted: true, hasLocalCustomerProfile: true, mode: "helper" }));
    setReturnTab("home");
    setView("home");
    setTrackingEnabled(false);
  };
  const openOperationsPreview = () => {
    setState((previous) => ({ ...previous, entryCompleted: true, mode: "customer" }));
    setOperationsSection("overview");
    setView("operations-preview");
  };
  const openApplicationStatus = () => {
    setReturnTab("you");
    setView("application-status");
  };
  const sendSupportInboxMessage = async (message: string) => {
    const profile = await getCurrentAuthProfile();
    if (!profile) {
      const previewCase: SupportCase = { id: "CASE-" + Date.now().toString(36), requestId: "", category: "general_support", description: message, status: "open", createdAt: new Date().toISOString() };
      setState((previous) => ({ ...previous, supportCases: [previewCase, ...previous.supportCases] }));
      Alert.alert("Demo support message", "This message is saved only in the local preview. Sign in to open a live support case.");
      return;
    }
    try {
      let caseId = activeSupportCaseId;
      if (!caseId) {
        const created = await createCustomerSupportCase({ category: "general_support", message, priority: "normal" });
        caseId = created.id; setActiveSupportCaseId(caseId);
        const supportCase: SupportCase = { id: created.id, requestId: created.request_id ?? "", category: created.category, description: created.first_message?.body ?? message, status: created.status, createdAt: created.created_at };
        setState((previous) => ({ ...previous, supportCases: [supportCase, ...previous.supportCases] }));
        if (created.first_message) setRemoteSupportMessages((previous) => [...previous, { id: created.first_message!.id, case_id: created.id, author_id: profile.id, body: created.first_message!.body, created_at: created.first_message!.created_at }]);
        Alert.alert("Support case created", "Your message is now in the support queue.");
        return;
      }
      const saved = await sendCustomerSupportMessage(caseId, message);
      setRemoteSupportMessages((previous) => [...previous, saved]);
    } catch (error) { Alert.alert("Message not sent", error instanceof Error ? error.message : "Please try again."); }
  };

  const saveNotificationPreferences = async (preferences: NotificationPreferences) => {
    const profile = await getCurrentAuthProfile();
    if (profile) {
      try {
        await updateCustomerNotificationPreferences({ requestUpdates: preferences.requestUpdates, routineReminders: preferences.routineReminders, communityNews: preferences.communityNews, smsRequestUpdates: preferences.smsRequestUpdates, smsRoutineReminders: preferences.smsRoutineReminders });
      } catch (error) {
        Alert.alert("Preferences not saved", error instanceof Error ? error.message : "Could not save notification preferences.");
        return;
      }
    }
    setState((previous) => ({ ...previous, notificationPreferences: preferences }));
  };

  const loadReviewQueue = async () => {
    setReviewQueueLoading(true); setReviewQueueError("");
    try { setReviewQueue(await getVerificationReviewQueue()); }
    catch (error) { setReviewQueue(null); setReviewQueueError(error instanceof Error ? error.message : "This account does not have reviewer access."); }
    finally { setReviewQueueLoading(false); }
  };
  const openOperationsDashboard = async () => {
    const profile = await getCurrentAuthProfile();
    if (!profile) { Alert.alert("Reviewer sign-in required", "Sign in with an authorised verification reviewer or operations administrator account to open the live dashboard."); return; }
    setState((previous) => ({ ...previous, entryCompleted: true, mode: "customer" }));
    setView("operations-dashboard"); setReviewQueue(null);
    void loadReviewQueue();
  };
  const openReviewerEvidence = async (evidenceId: string) => {
    try { const result = await getReviewerEvidenceLink(evidenceId); await Linking.openURL(result.signedUrl); }
    catch (error) { Alert.alert("Document not opened", error instanceof Error ? error.message : "The file is not available for review."); }
  };
  const decideEvidence = async (evidenceId: string, decision: "accepted" | "rejected") => {
    try { await reviewHelperEvidence(evidenceId, decision, decision === "accepted" ? "evidence_verified" : "evidence_not_acceptable"); await loadReviewQueue(); }
    catch (error) { Alert.alert("Evidence decision not saved", error instanceof Error ? error.message : "Please refresh and try again."); }
  };
  const decideApplication = async (applicationId: string, decision: "approved" | "rejected" | "more_information_required") => {
    const reasonCode = decision === "approved" ? "verification_completed" : decision === "rejected" ? "verification_failed" : "additional_information_required";
    try { await decideHelperApplication(applicationId, decision, reasonCode); await loadReviewQueue(); Alert.alert("Decision recorded", "The helper application decision has been saved and audited."); }
    catch (error) { Alert.alert("Decision not saved", error instanceof Error ? error.message : "The server rejected this decision."); }
  };

  const saveHelperApplication = async (application: HelperApplicationDraft) => {
    const profile = await getCurrentAuthProfile();
    if (!profile) throw new Error("Sign in or create a customer account and verify your email before applying. Your application has not been saved.");
    if (profile.email.trim().toLowerCase() !== application.email.trim().toLowerCase()) {
      throw new Error("The application email must match the signed-in account email.");
    }

    const existingApplication = await getMyHelperApplication();
    let evidence = await getMyHelperEvidence();
    const documents = [
      { kind: "profile_photo" as const, uri: application.profilePhotoUri, label: "profile photo" },
      { kind: "identity_front" as const, uri: application.identityDocumentFrontUri, label: "front of your identity document" },
      { kind: "identity_back" as const, uri: application.identityDocumentBackUri, label: "back of your identity document" },
    ];
    const hasUsableEvidence = (kind: string) => evidence.some((item) => item.kind === kind && item.scan_state !== "rejected" && item.review_state !== "rejected");
    for (const document of documents) {
      if (!hasUsableEvidence(document.kind) && !document.uri) {
        throw new Error(`Please select the ${document.label}. All three verification images are required before submission.`);
      }
    }

    let saved = existingApplication;
    if (!existingApplication || existingApplication.status === "more_information_required") {
      saved = await submitHelperApplication({
        fullName: application.fullName, phone: application.phone, services: application.services,
        areas: application.areas, available: application.available, verificationConsent: true,
        consentVersion: "helper-verification-v1",
      });
    } else if (["submitted", "under_review"].includes(existingApplication.status)) {
      const same = existingApplication.full_name.trim() === application.fullName.trim()
        && existingApplication.phone_e164 === application.phone
        && [...existingApplication.services].sort().join("|") === [...application.services].sort().join("|")
        && [...existingApplication.areas].sort().join("|") === [...application.areas].sort().join("|");
      if (!same) throw new Error("Your application is already with the review team. You can upload missing evidence, but details cannot be changed until the reviewer requests more information.");
    } else {
      throw new Error("This application is closed. Contact support before submitting another application.");
    }
    if (!saved) throw new Error("The server did not return your helper application.");

    try {
      for (const document of documents) {
        const current = evidence.find((item) => item.kind === document.kind && item.scan_state !== "rejected" && item.review_state !== "rejected");
        const shouldReplaceForResubmission = existingApplication?.status === "more_information_required" && Boolean(document.uri);
        if ((!current || shouldReplaceForResubmission) && document.uri) {
          await uploadHelperEvidence(saved.id, document.kind, document.uri);
          evidence = await getMyHelperEvidence();
        }
      }
    } catch (error) {
      const latestEvidence = await getMyHelperEvidence().catch(() => evidence);
      const next = { ...mapRemoteHelperApplication(saved, profile.email, latestEvidence), profilePhotoUri: application.profilePhotoUri, identityDocumentFrontUri: application.identityDocumentFrontUri, identityDocumentBackUri: application.identityDocumentBackUri };
      setState((previous) => ({ ...previous, helperApplication: next }));
      throw new Error("Your application is saved in Supabase, but a verification image did not finish uploading. Open your Helper application and retry the missing image. " + (error instanceof Error ? error.message : ""));
    }

    const latestEvidence = await getMyHelperEvidence();
    const next = { ...mapRemoteHelperApplication(saved, profile.email, latestEvidence), profilePhotoUri: application.profilePhotoUri, identityDocumentFrontUri: application.identityDocumentFrontUri, identityDocumentBackUri: application.identityDocumentBackUri };
    setState((previous) => ({ ...previous, helperApplication: next }));
  };
  const changeHelperAvailability = async (available: boolean) => {
    try {
      if (!available) {
        await setHelperAvailability(false);
        await refreshLiveHelperWork();
        return;
      }
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        Alert.alert("Location access required", "Helpers must allow location while online so the app can offer nearby jobs only.", [
          { text: "Cancel", style: "cancel" },
          { text: "Open settings", onPress: () => { void Linking.openSettings().catch(() => undefined); } },
        ]);
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await setHelperAvailability(true, { latitude: position.coords.latitude, longitude: position.coords.longitude });
      await refreshLiveHelperWork();
    } catch (error) {
      Alert.alert("Availability not changed", error instanceof Error ? error.message : "You cannot go online until verification is complete.");
    }
  };
  const handleHelperOffer = async (offerId: string, accept: boolean) => {
    if (accept) { Alert.alert("Agree on the price first", "Use Accept price or Send counteroffer. The job is assigned only after both sides agree."); return; }
    try {
      await respondToHelperOffer(offerId, false);
      await refreshLiveHelperWork();
      Alert.alert("Offer declined", "You declined this request.");
    } catch (error) { Alert.alert("Offer response not saved", error instanceof Error ? error.message : "Refresh your offers and try again."); }
  };
  const handleHelperAdvance = async (requestId: string, status: HelperJobStage) => {
    try { await updateHelperJobStatus(requestId, status); patchRequest(requestId, { status }); await refreshLiveHelperWork(); }
    catch (error) { Alert.alert("Job update not saved", error instanceof Error ? error.message : "The server rejected this job transition."); }
  };
  const handleHelperCompletion = async (requestId: string, code: string) => {
    try { await confirmHelperJobCompletion(requestId, code); await refreshLiveHelperWork(); Alert.alert("Job completed", "The customer's code was accepted. The job has been marked completed on the server."); }
    catch (error) { Alert.alert("Completion not confirmed", error instanceof Error ? error.message : "Check the code with the customer and try again."); }
  };

  const signOut = () => Alert.alert("Sign out?", "You'll return to the welcome screen. Your local preview data will stay saved on this device.", [
    { text: "Cancel", style: "cancel" },
    { text: "Sign out", style: "destructive", onPress: () => {
      const pushToken = expoPushTokenRef.current;
      if (pushToken) {
        void unregisterExpoPushToken(pushToken).catch((error) => console.warn("Push token could not be removed on sign-out", error));
        expoPushTokenRef.current = null;
      }
      void signOutCustomer().catch((error) => console.warn("Supabase sign-out failed", error));
      setState((previous) => ({ ...previous, entryCompleted: false, mode: "customer" }));
      setView("home");
      setTrackingEnabled(false);
      setTrackingRequestId(null);
    } }
  ]);

  const patchRequest = (id: string, patch: Partial<ServiceRequest>) => {
    setState((previous) => ({ ...previous, requests: previous.requests.map((item) => item.id === id ? { ...item, ...patch } : item) }));
  };
  const createRequest = async (input: { serviceId: string; description: string; area: string; address: string; preferredWindow: string; scheduledAt?: string; budgetMinor: number; location: GeoPoint }) => {
    if (!input.location) throw new Error("Allow location access to submit a service request.");
    const authProfile = await getCurrentAuthProfile();
    let request: ServiceRequest;
    if (authProfile) {
      const saved = await createServiceRequest({ serviceId: input.serviceId, description: input.description, area: input.area, address: input.address, preferredWindow: input.preferredWindow, scheduledAt: input.scheduledAt, latitude: input.location.latitude, longitude: input.location.longitude, budgetMinor: input.budgetMinor });
      request = {
        id: saved.id, serviceId: saved.service_id, taskTitle: saved.task_title, description: saved.description,
        area: saved.area, address: saved.address_snapshot.address, preferredWindow: saved.preferred_window,
        scheduledAt: saved.scheduled_at ?? undefined, requestedOn: "Just now", status: saved.status, paymentState: saved.payment_state ?? "unpaid",
        helperId: null, completionCode: null, customerBudgetMinor: saved.customer_budget_minor ?? input.budgetMinor, agreedPriceMinor: null, agreedCurrency: "NGN", customerLocation: input.location, trackingProgress: 0,
      };
    } else {
      const service = serviceFor(input.serviceId);
      const now = new Date();
      request = {
        id: "NH-" + now.getTime().toString(36) + "-" + Math.random().toString(36).slice(2, 6), serviceId: service.id,
        taskTitle: input.description.trim() ? input.description.trim().slice(0, 54) : service.name,
        description: input.description.trim() || service.description, area: state.area, address: input.address.trim(),
        preferredWindow: input.preferredWindow, scheduledAt: input.scheduledAt, requestedOn: "Just now", status: "matching",
        helperId: null, completionCode: String(Math.floor(100000 + Math.random() * 900000)), customerBudgetMinor: input.budgetMinor, agreedPriceMinor: null, agreedCurrency: "NGN",
        customerLocation: input.location, trackingProgress: 0,
      };
      Alert.alert("Demo request", "This request is saved only on this device. Sign in with a verified account to submit it to the live service.");
    }
    setState((previous) => ({ ...previous, requests: [request, ...previous.requests] }));
    setSelectedRequestId(request.id); setReturnTab("requests"); setView("request-detail");
  };
  const saveRoutine = async (input: { serviceId: string; title: string; address: string; frequency: string; nextDate: string; scheduledAt: string }) => {
    const profile = await getCurrentAuthProfile();
    if (profile) {
      try {
        const saved = await saveCustomerRoutine({
          routineId: editingRoutine && /^[0-9a-f-]{36}$/i.test(editingRoutine.id) ? editingRoutine.id : null,
          serviceId: input.serviceId, area: state.area, title: input.title.trim(), address: input.address.trim(),
          frequency: input.frequency, scheduledAt: input.scheduledAt,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos",
        });
        const routine: Routine = { id: saved.id, serviceId: saved.service_id, title: saved.title, address: saved.address ?? input.address,
          frequency: saved.frequency as Routine["frequency"], nextDate: new Date(saved.next_run_at).toLocaleDateString("en-NG"), scheduledAt: saved.next_run_at, active: saved.status === "active" };
        setState((previous) => ({ ...previous, routines: [routine, ...previous.routines.filter((item) => item.id !== routine.id && item.id !== editingRoutine?.id)] }));
        setEditingRoutine(null); setActivitySection("routines"); setView("requests");
        Alert.alert("Routine saved", "Your recurring schedule is saved in Supabase. Each scheduled visit becomes a separate request and goes through normal helper matching.");
        return;
      } catch (error) {
        Alert.alert("Routine not saved", error instanceof Error ? error.message : "Check the date, address and network connection.");
        return;
      }
    }
    const routine: Routine = { id: "RT-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6), serviceId: input.serviceId,
      title: input.title.trim(), address: input.address.trim(), frequency: input.frequency, nextDate: input.nextDate, scheduledAt: input.scheduledAt, active: true };
    setState((previous) => ({ ...previous, routines: [routine, ...previous.routines] }));
    setEditingRoutine(null); setActivitySection("routines"); setView("requests");
    Alert.alert("Demo routine", "This schedule is saved only in the local preview. Sign in with a verified customer account to create a live recurring schedule.");
  };

  const openRoutineEditor = (routine: Routine) => {
    setEditingRoutine(routine);
    setReturnTab("requests");
    setView("routine-compose");
  };
  const deleteRoutine = (routine: Routine) => {
    Alert.alert("Cancel this recurring schedule?", "This stops future visits from being generated. Any requests already created remain separate.", [
      { text: "Keep schedule", style: "cancel" },
      { text: "Cancel schedule", style: "destructive", onPress: () => {
        void (async () => {
          const profile = await getCurrentAuthProfile();
          const isRemote = Boolean(profile && /^[0-9a-f-]{36}$/i.test(routine.id));
          if (isRemote) {
            try { await setCustomerRoutineStatus(routine.id, "cancelled"); }
            catch (error) { Alert.alert("Schedule not cancelled", error instanceof Error ? error.message : "Please retry."); return; }
          }
          setState((previous) => ({ ...previous, routines: previous.routines.filter((item) => item.id !== routine.id) }));
          Alert.alert("Schedule cancelled", isRemote ? "Future recurring visits have been stopped on the server." : "This demo schedule was removed from this device.");
        })();
      } }
    ]);
  };

  const acceptRequest = (request: ServiceRequest) => {
    if (request.status !== "matching"
      || !helperCanReceiveRequest({ ...currentHelper, available: state.helperOnline }, request, currentHelperJobs)
      || !helperScheduleAllowsRequest(state.helperAvailabilitySchedule, request)) {
      Alert.alert("Request no longer available", "This request no longer matches your approval, availability, working hours, services, area or capacity.");
      return;
    }
    patchRequest(request.id, { status: "assigned", helperId: currentHelper.id });
    setSelectedRequestId(request.id);
    setReturnTab("requests");
    setView("request-detail");
  };
  const markAllRemoteNotificationsRead = async () => {
    try {
      await markAllNotificationsRead();
      setRemoteNotifications((previous) => previous.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })));
    } catch (error) { Alert.alert("Notifications not updated", error instanceof Error ? error.message : "Please try again."); }
  };
  const openRemoteNotification = async (notification: RemoteNotification) => {
    if (!notification.read_at) {
      void markNotificationRead(notification.id).catch((error) => console.warn("Notification read status did not save", error));
      setRemoteNotifications((previous) => previous.map((item) => item.id === notification.id ? { ...item, read_at: new Date().toISOString() } : item));
    }
    const reference = notification.payload_reference ?? {};
    if (reference.aggregateType === "service_request" && reference.aggregateId) {
      if (state.mode === "helper") { void refreshLiveHelperWork(); return; }
      try {
        const rows = await getCustomerRequests();
        const remote = rows.find((item) => item.id === reference.aggregateId);
        if (remote) {
          const mapped = mapRemoteCustomerRequest(remote);
          setState((previous) => ({ ...previous, requests: [mapped, ...previous.requests.filter((item) => item.id !== mapped.id)] }));
          openDetail(mapped, "notifications");
        } else Alert.alert("Request update", "This request is no longer available in your account.");
      } catch (error) { Alert.alert("Request unavailable", error instanceof Error ? error.message : "Refresh your requests and try again."); }
    } else if (reference.aggregateType === "helper_application") {
      setReturnTab("you");
      setView("application-status");
    }
  };

  const refreshCustomerRequestStatus = async (request: ServiceRequest) => {
    try {
      const rows = await getCustomerRequests();
      const latest = rows.find((row) => row.id === request.id);
      if (!latest) throw new Error("This request could not be found in your customer account.");
      patchRequest(request.id, mapRemoteCustomerRequest(latest));
      Alert.alert("Request updated", "The latest status has been loaded from Supabase.");
    } catch (error) { Alert.alert("Status not refreshed", error instanceof Error ? error.message : "Please try again."); }
  };

  const issueCompletionCode = async (request: ServiceRequest) => {
    const profile = await getCurrentAuthProfile();
    if (!profile) { Alert.alert("Sign in required", "Completion codes are available only for live service requests in your signed-in account."); return; }
    setCompletionCodeLoading(true);
    try {
      const result = await issueCustomerCompletionCode(request.id);
      setCompletionCodes((previous) => ({ ...previous, [request.id]: { code: result.code, expiresAt: result.expiresAt } }));
    } catch (error) {
      Alert.alert("Code not generated", error instanceof Error ? error.message : "Please try again after a short wait.");
    } finally { setCompletionCodeLoading(false); }
  };

  const cancelRequest = (request: ServiceRequest) => {
    if (!customerCanCancelRequest(request)) {
      Alert.alert("Contact support", "This request has progressed too far to cancel here. Please contact support for help.");
      return;
    }
    Alert.alert("Cancel this request?", "The helper match or assignment will be stopped for this local preview.", [
      { text: "Keep request", style: "cancel" },
      { text: "Cancel request", style: "destructive", onPress: () => {
        void (async () => {
          try {
            const authProfile = await getCurrentAuthProfile();
            if (authProfile) await cancelCustomerRequest(request.id);
            patchRequest(request.id, { status: "cancelled", helperId: null, completionCode: null });
            Alert.alert("Request cancelled", authProfile ? "Your request has been cancelled on the server." : "This demo request has been cancelled on this device.");
          } catch (error) {
            Alert.alert("Cancellation not completed", error instanceof Error ? error.message : "Please try again.");
          }
        })();
      } }
    ]);
  };

  const declineRequest = (id: string) => {
    setState((previous) => ({ ...previous, declinedRequestIds: [...previous.declinedRequestIds, id] }));
    setView("requests");
  };
  const advanceJob = (request: ServiceRequest) => {
    const next: Partial<Record<RequestStatus, RequestStatus>> = { assigned: "on_the_way", on_the_way: "in_progress", in_progress: "awaiting_confirmation" };
    const status = next[request.status];
    if (!status) return;
    patchRequest(request.id, { status });
    if (status === "awaiting_confirmation") {
      Alert.alert("Work marked complete", "The customer can now review the work and confirm it with their private completion code.");
    }
  };
  const confirmCompletion = (request: ServiceRequest) => {
    if (!customerCanConfirmCompletion(request)) {
      Alert.alert("Not ready to confirm", "The helper must first mark the job as ready, and a valid customer completion code must be available.");
      return;
    }
    Alert.alert("Confirm completed service?", "Confirm only after you have checked that the work is finished and satisfactory.", [
      { text: "Not yet", style: "cancel" },
      { text: "Confirm completion", onPress: () => {
        patchRequest(request.id, { status: "completed", completionCode: null, trackingProgress: 100, locationSharingActive: false });
        setTrackingEnabled(false);
        setTrackingRequestId(null);
        Alert.alert("Request completed", "Thanks for confirming. This request is now marked as complete.");
      } }
    ]);
  };
  const openReview = (request: ServiceRequest) => {
    if (request.status !== "completed" || !request.helperId) return;
    setReviewingRequest(request);
    setReturnTab("requests");
    setView("review-compose");
  };
  const saveReview = async (rating: number, comment: string) => {
    if (!reviewingRequest?.helperId || reviewingRequest.status !== "completed") return;
    const profile = await getCurrentAuthProfile();
    if (profile && /^[0-9a-f-]{36}$/i.test(reviewingRequest.id)) {
      try {
        const saved = await createCustomerReview({ requestId: reviewingRequest.id, rating, comment: comment.trim() });
        const review: ServiceReview = { id: saved.id, requestId: saved.request_id, helperId: saved.helper_id, rating: saved.rating, comment: saved.comment ?? "", submittedAt: saved.created_at };
        setState((previous) => ({ ...previous, reviews: [...previous.reviews.filter((item) => item.requestId !== reviewingRequest.id), review] }));
        setReviewingRequest(null); setView("request-detail");
        Alert.alert("Thanks for your feedback", "Your review has been submitted to Supabase and is awaiting moderation.");
        return;
      } catch (error) { Alert.alert("Review not submitted", error instanceof Error ? error.message : "This service may not be eligible for a review yet."); return; }
    }
    const review: ServiceReview = { id: "RV-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6), requestId: reviewingRequest.id, helperId: reviewingRequest.helperId, rating, comment: comment.trim(), submittedAt: new Date().toISOString() };
    setState((previous) => ({ ...previous, reviews: [...previous.reviews.filter((item) => item.requestId !== reviewingRequest.id), review] }));
    setReviewingRequest(null); setView("request-detail");
    Alert.alert("Demo feedback saved", "This review is saved only in the local preview. Sign in to submit a live review.");
  };

  const openIssueReport = (request: ServiceRequest) => {
    setReportingRequest(request);
    setReturnTab("requests");
    setView("issue-report");
  };
  const saveIssueReport = async (category: string, description: string) => {
    if (!reportingRequest) return;
    const profile = await getCurrentAuthProfile();
    if (profile && /^[0-9a-f-]{36}$/i.test(reportingRequest.id)) {
      try {
        const existingCase = state.supportCases.find((item) => item.requestId === reportingRequest.id && /^[0-9a-f-]{36}$/i.test(item.id));
        if (existingCase) {
          const sent = await sendCustomerSupportMessage(existingCase.id, description.trim());
          setRemoteSupportMessages((previous) => [...previous, sent]);
          Alert.alert("Message sent", "Your message has been added to the existing support case.");
        } else {
          const saved = await createCustomerSupportCase({ requestId: reportingRequest.id, category, message: description.trim(), priority: "normal" });
          const newCase: SupportCase = { id: saved.id, requestId: saved.request_id ?? reportingRequest.id, category: saved.category, description: saved.first_message?.body ?? description.trim(), status: saved.status, createdAt: saved.created_at };
          setState((previous) => ({ ...previous, supportCases: [newCase, ...previous.supportCases] }));
          if (saved.first_message) setRemoteSupportMessages((previous) => [...previous, { id: saved.first_message!.id, case_id: saved.id, author_id: profile.id, body: saved.first_message!.body, created_at: saved.first_message!.created_at }]);
          Alert.alert("Support case submitted", "Your report is now in the secure support queue.");
        }
        setReportingRequest(null); setView("request-detail");
        return;
      } catch (error) { Alert.alert("Support request not sent", error instanceof Error ? error.message : "Please try again."); return; }
    }
    const supportCase: SupportCase = { id: "CASE-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6), requestId: reportingRequest.id, category, description: description.trim(), status: "open", createdAt: new Date().toISOString() };
    setState((previous) => ({ ...previous, supportCases: [supportCase, ...previous.supportCases] }));
    setReportingRequest(null); setView("request-detail");
    Alert.alert("Demo report saved", "This report is stored only in the local preview. Sign in to contact the live support team.");
  };

  const locateAndShare = async (request: ServiceRequest) => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        Alert.alert("Location permission needed", "Allow location access while using the app to share your position with the customer.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point: GeoPoint = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy ?? undefined, updatedAt: new Date().toISOString() };
      await startRequestLocationSharing(request.id, { latitude: point.latitude, longitude: point.longitude, accuracyM: point.accuracy });
      patchRequest(request.id, { helperLocation: point, trackingSource: "device", locationSharingActive: true });
      setTrackingRequestId(request.id);
      setTrackingEnabled(true);
      Alert.alert("Location sharing started", "Your live GPS will be shared securely with the customer for this active request.");
    } catch {
      Alert.alert("Couldn't get location", "Check that location services are enabled and try again.");
    }
  };

  useEffect(() => {
    if (!trackingEnabled || state.mode !== "helper"
      || !selectedRequest || trackingRequestId !== selectedRequest.id
      || !["assigned", "on_the_way", "in_progress"].includes(selectedRequest.status)) return;

    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (cancelled) return;
        if (permission.status !== "granted") {
          setTrackingEnabled(false);
          setTrackingRequestId(null);
          patchRequest(selectedRequest.id, { locationSharingActive: false });
          Alert.alert("Location permission changed", "Live sharing was stopped because location permission is no longer available.");
          return;
        }
        const nextSubscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 8000, distanceInterval: 15 },
          (position) => {
            if (cancelled) return;
            const point = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy ?? undefined, updatedAt: new Date().toISOString() };
            patchRequest(selectedRequest.id, { helperLocation: point, trackingSource: "device", locationSharingActive: true });
            void publishRequestLocation(selectedRequest.id, { latitude: point.latitude, longitude: point.longitude, accuracyM: point.accuracy })
              .catch((error) => console.warn("Could not publish helper GPS update", error));
          }
        );
        if (cancelled) nextSubscription.remove();
        else subscription = nextSubscription;
      } catch {
        if (!cancelled) {
          setTrackingEnabled(false);
          setTrackingRequestId(null);
          patchRequest(selectedRequest.id, { locationSharingActive: false });
          Alert.alert("Live updates unavailable", "Your last shared position is saved, but continuous foreground updates could not start.");
        }
      }
    })();
    return () => { cancelled = true; subscription?.remove(); };
  }, [trackingEnabled, trackingRequestId, state.mode, selectedRequestId, selectedRequest?.status]);

  useEffect(() => {
    if (trackingEnabled && (state.mode !== "helper"
      || !selectedRequest || trackingRequestId !== selectedRequest.id
      || !["assigned", "on_the_way", "in_progress"].includes(selectedRequest.status))) {
      setTrackingEnabled(false);
      setTrackingRequestId(null);
      if (selectedRequest?.locationSharingActive) patchRequest(selectedRequest.id, { locationSharingActive: false });
    }
  }, [trackingEnabled, trackingRequestId, state.mode, selectedRequestId, selectedRequest?.status]);

  useEffect(() => {
    const request = selectedRequest;
    if (state.mode !== "customer" || view !== "request-detail" || !request
      || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(request.id)) return;
    let cancelled = false;
    let loading = false;
    const refreshRequestAndLocation = async () => {
      if (loading) return;
      loading = true;
      try {
        const rows = await getCustomerRequests();
        if (cancelled) return;
        const remote = rows.find((row) => row.id === request.id);
        if (!remote) return;
        patchRequest(request.id, mapRemoteCustomerRequest(remote));
        if (!["assigned", "on_the_way", "in_progress"].includes(remote.status)) {
          patchRequest(request.id, { locationSharingActive: false });
          return;
        }
        const latest = await getRequestLiveLocation(request.id);
        if (cancelled) return;
        if (latest) {
          patchRequest(request.id, {
            helperLocation: {
              latitude: Number(latest.latitude),
              longitude: Number(latest.longitude),
              accuracy: latest.accuracy_m ?? undefined,
              updatedAt: latest.recorded_at,
            },
            trackingSource: "device",
            locationSharingActive: Date.parse(latest.expires_at) > Date.now(),
          });
        } else {
          patchRequest(request.id, { locationSharingActive: false });
        }
      } catch (error) {
        console.warn("Could not refresh the request or helper's shared location", error);
      } finally {
        loading = false;
      }
    };
    void refreshRequestAndLocation();
    const timer = setInterval(() => { void refreshRequestAndLocation(); }, 10_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [state.mode, view, selectedRequestId]);

  const stopLocationSharing = (request: ServiceRequest) => {
    setTrackingEnabled(false);
    setTrackingRequestId(null);
    patchRequest(request.id, { locationSharingActive: false });
    void stopRequestLocationSharing(request.id).catch((error) => console.warn("Could not stop server location sharing", error));
    Alert.alert("Location sharing stopped", "Your live location is no longer being shared. The last position remains visible as a previous update.");
  };

  const moveDemoRoute = (request: ServiceRequest) => {
    if (request.locationSharingActive) {
      setTrackingEnabled(false);
      setTrackingRequestId(null);
    }
    const destination = request.customerLocation ?? { latitude: 6.5244, longitude: 3.3792, updatedAt: new Date().toISOString() };
    const start = request.helperLocation ?? { latitude: destination.latitude + 0.006, longitude: destination.longitude - 0.006, updatedAt: new Date().toISOString() };
    const progress = Math.min(100, (request.trackingProgress || 0) + 20);
    const point: GeoPoint = {
      latitude: start.latitude + (destination.latitude - start.latitude) * 0.2,
      longitude: start.longitude + (destination.longitude - start.longitude) * 0.2,
      updatedAt: new Date().toISOString()
    };
    patchRequest(request.id, { helperLocation: progress >= 100 ? destination : point, trackingProgress: progress, trackingSource: "simulation", locationSharingActive: false });
  };
  const openDirections = (request: ServiceRequest) => {
    const target = request.customerLocation ? request.customerLocation.latitude + "," + request.customerLocation.longitude : encodeURIComponent(request.address);
    Linking.openURL("https://www.google.com/maps/dir/?api=1&destination=" + target).catch(() => Alert.alert("Maps unavailable", "Open your maps app and search for the saved address."));
  };
  const switchMode = (mode: "customer" | "helper") => {
    setState((previous) => ({ ...previous, mode }));
    setView("home");
    setTrackingEnabled(false);
    setTrackingRequestId(null);
  };

  const allServicesScreen = () => {
    const homeIds = new Set(["gas", "water", "waste", "laundry", "cleaning"]);
    const repairIds = new Set(["electrical", "plumbing"]);
    const errandIds = new Set(["market", "parcel", "moving"]);
    const inCategory = (service: Service) => catalogueCategory === "All"
      || (catalogueCategory === "Home" && homeIds.has(service.id))
      || (catalogueCategory === "Repairs" && repairIds.has(service.id))
      || (catalogueCategory === "Errands" && errandIds.has(service.id));
    const order = ["gas", "water", "laundry", "cleaning", "electrical", "plumbing", "market", "parcel", "moving", "waste"];
    const filtered = [...SERVICES].sort((a, b) => (order.indexOf(a.id) < 0 ? order.length : order.indexOf(a.id)) - (order.indexOf(b.id) < 0 ? order.length : order.indexOf(b.id)))
      .filter((service) => inCategory(service)
        && `${service.name} ${service.shortName} ${service.description}`.toLowerCase().includes(catalogueQuery.trim().toLowerCase()));
    return <View style={styles.flex}>
      <BackHeader title="All services" onBack={goBack} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.catalogueSearch}>
          <Ionicons name="search-outline" size={19} color={C.secondary} />
          <TextInput accessibilityLabel="Search services" value={catalogueQuery} onChangeText={setCatalogueQuery} placeholder={'Try “leaking tap” or “gas”'} placeholderTextColor={C.subtle} returnKeyType="search" style={styles.catalogueSearchInput} />
          {catalogueQuery ? <Pressable accessibilityRole="button" accessibilityLabel="Clear service search" onPress={() => setCatalogueQuery("")}><Ionicons name="close-circle" size={18} color={C.subtle} /></Pressable> : null}
        </View>
        <View style={styles.catalogueCategories}>
          {(["All", "Home", "Repairs", "Errands"] as const).map((category) => <Pressable accessibilityRole="button" accessibilityState={{ selected: catalogueCategory === category }} key={category} onPress={() => setCatalogueCategory(category)} style={[styles.catalogueCategory, catalogueCategory === category && styles.catalogueCategoryActive]}><Text style={[styles.catalogueCategoryText, catalogueCategory === category && styles.catalogueCategoryTextActive]}>{category}</Text></Pressable>)}
        </View>
        <View style={styles.catalogueGrid}>
          {filtered.map((service) => {
            const quoteFirst = QUOTE_FIRST_SERVICE_IDS.has(service.id);
            const arrival = SERVICE_ARRIVAL_GUIDES[service.id] ?? "Check availability";
            return <Pressable accessibilityRole="button" key={service.id} onPress={() => startCompose(service.id)} style={({ pressed }) => [styles.catalogueCard, pressed && styles.pressed]}>
              <View style={styles.catalogueCardTop}>
                <ServiceIcon service={service} size={19} />
                <View style={styles.catalogueCardCopy}>
                  <Text style={styles.catalogueCardName} numberOfLines={1}>{service.shortName}</Text>
                  <Text style={styles.catalogueCardDescription} numberOfLines={1}>{service.description}</Text>
                </View>
              </View>
              <View style={styles.catalogueCardFooter}>
                <View style={[styles.catalogueModeBadge, quoteFirst ? styles.catalogueModeQuote : styles.catalogueModeOffer]}>
                  <Text style={[styles.catalogueModeText, quoteFirst ? styles.catalogueModeTextQuote : styles.catalogueModeTextOffer]}>{quoteFirst ? "Quote first" : "Offer price"}</Text>
                </View>
                <Text style={styles.catalogueArrival}>{arrival}</Text>
              </View>
            </Pressable>;
          })}
        </View>
        {!filtered.length ? <EmptyState icon="search-outline" title="No services found" detail="Try a different search or choose another category." action="Clear search" onAction={() => { setCatalogueQuery(""); setCatalogueCategory("All"); }} /> : null}
        <Text style={styles.catalogueFootnote}>Arrival times are typical guides, not confirmed ETAs. Your final price is agreed with the helper before payment.</Text>
      </ScrollView>
    </View>;
  };

  const customerHome = () => {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const active = state.requests.find((item) => !["completed", "cancelled"].includes(item.status));
    const lastCompleted = state.requests.find((item) => item.status === "completed");
    const quickServiceIds = ["gas", "laundry", "cleaning", "electrical", "plumbing", "water", "market"];
    const quickServices = quickServiceIds.map((id) => SERVICES.find((service) => service.id === id)).filter((service): service is Service => Boolean(service));
    const visibleServices = (serviceSearch.trim()
      ? SERVICES.filter((service) => `${service.name} ${service.shortName} ${service.description}`.toLowerCase().includes(serviceSearch.trim().toLowerCase()))
      : quickServices).slice(0, serviceSearch.trim() ? SERVICES.length : 7);
    const helperLabel = displayPersonName(active?.helperName ?? undefined, "Your helper");
    const activeTitle = !active ? "" : active.status === "matching" ? "We’re finding a nearby helper" : active.status === "assigned" ? `${helperLabel || "Your helper"} accepted your request` : active.status === "on_the_way" ? `${helperLabel || "Your helper"} is on the way` : active.status === "awaiting_confirmation" ? "Check the work, then confirm it" : "Your service is underway";
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.homeTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.homeSub}>{greeting}</Text>
            <Text style={styles.homeTitle}>{displayPersonName(state.customerName).split(" ")[0]}</Text>
            <Pressable accessibilityRole="button" style={styles.locationLine} onPress={() => { setReturnTab("home"); setView("addresses"); }}>
              <Ionicons name="location" size={15} color={C.primary} />
              <Text style={styles.locationText}>{state.area || "Set your location"}</Text>
              <Ionicons name="chevron-down" size={14} color={C.secondary} />
            </Pressable>
          </View>
          <View style={styles.homeActions}>
            <IconButton icon="notifications-outline" label="Open notifications" onPress={() => { setReturnTab("home"); setView("notifications"); }} />
            <Pressable accessibilityRole="button" accessibilityLabel="Open your account" onPress={() => setView("you")} style={({ pressed }) => [pressed && styles.pressed]}>
              <Avatar initials={displayPersonInitials(state.customerName)} />
            </Pressable>
          </View>
        </View>

        <View style={styles.homeSearch}>
          <Ionicons name="search-outline" size={19} color={C.secondary} />
          <TextInput accessibilityLabel="Search services" value={serviceSearch} onChangeText={setServiceSearch} placeholder="What do you need help with?" placeholderTextColor={C.subtle} returnKeyType="search" style={styles.homeSearchInput} />
          {serviceSearch ? <Pressable accessibilityRole="button" accessibilityLabel="Clear service search" onPress={() => setServiceSearch("")}><Ionicons name="close-circle" size={18} color={C.subtle} /></Pressable> : null}
        </View>
        {active ? (
          <View style={styles.activeRequestCard}>
            <View style={styles.activeRequestTop}>
              <Text style={styles.activeRequestEyebrow}>{serviceFor(active.serviceId).shortName.toUpperCase()} · {statusLabel(active.status).toUpperCase()}</Text>
              <View style={styles.activeRequestLiveDot} />
            </View>
            <Text style={styles.activeRequestTitle}>{activeTitle}</Text>
            <Text style={styles.activeRequestDescription}>{displayRequestTitle(active)} · {active.preferredWindow}</Text>
            {active.helperId && active.helperName ? <View style={styles.activeRequestHelperRow}>
              {active.helperPhotoUrl ? <Image source={{ uri: active.helperPhotoUrl }} style={styles.activeRequestHelperPhoto} /> : <Avatar initials={displayPersonInitials(active.helperName, "H")} />}
              <View style={{ flex: 1 }}>
                <Text style={styles.activeRequestHelperName}>{displayPersonName(active.helperName, "Your helper")}</Text>
                <View style={styles.activeRequestVerified}><Ionicons name="shield-checkmark" size={12} color={C.primary} /><Text style={styles.activeRequestVerifiedText}>Verified helper</Text></View>
              </View>
            </View> : null}
            <View style={styles.activeRequestFooter}>
              <Text style={styles.activeRequestTrust}>{active.locationSharingActive ? "Live location is available" : active.helperId ? "Your helper has accepted" : "Matching with approved helpers nearby"}</Text>
              <Pressable accessibilityRole="button" onPress={() => openDetail(active, "home")} style={styles.activeTrackButton}>
                <Text style={styles.activeTrackText}>Track</Text><Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        ) : null}

        <SectionHeading title="What do you need help with?" action="See all" onAction={() => setView("all-services")} />
        <Text style={styles.homeServiceIntro}>Choose a service below. You’ll describe the job and agree the price with a helper before payment.</Text>
        <View style={styles.homeServicesGrid}>
          {visibleServices.map((service) => (
            <Pressable accessibilityRole="button" key={service.id} onPress={() => startCompose(service.id)} style={({ pressed }) => [styles.homeServiceTile, pressed && styles.pressed]}>
              <ServiceIcon service={service} size={24} />
              <Text style={styles.homeServiceLabel} numberOfLines={1}>{service.shortName}</Text>
            </Pressable>
          ))}
          {!serviceSearch.trim() ? (
            <Pressable accessibilityRole="button" accessibilityLabel="See all services" onPress={() => setView("all-services")} style={({ pressed }) => [styles.homeServiceTile, styles.homeMoreTile, pressed && styles.pressed]}>
              <View style={styles.homeMoreIcon}><Ionicons name="grid-outline" size={21} color={C.primary} /></View>
              <Text style={styles.homeServiceLabel}>More</Text>
            </Pressable>
          ) : null}
          {serviceSearch.trim() && !visibleServices.length ? <View style={styles.serviceSearchEmpty}><Text style={styles.cardSub}>No matching service. Try another search.</Text></View> : null}
        </View>

        {!state.requests.length ? <View style={styles.homeFirstRequestCard}>
          <View style={styles.homeFirstRequestIcon}><Ionicons name="checkmark-circle-outline" size={22} color={C.primary} /></View>
          <Text style={styles.homeFirstRequestTitle}>New here? It’s simple.</Text>
          <Text style={styles.homeFirstRequestText}>1. Choose a service  ·  2. Describe the job  ·  3. Agree the price with your helper before payment.</Text>
        </View> : null}

        {lastCompleted ? <SectionHeading title="Book again" /> : null}
        {lastCompleted ? (
          <View style={styles.rebookCard}>
            <ServiceIcon service={serviceFor(lastCompleted.serviceId)} size={21} />
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{displayRequestTitle(lastCompleted)}</Text>
              <Text style={styles.rowSub}>Last: {lastCompleted.requestedOn}{lastCompleted.agreedPriceMinor != null ? ` · ${formatNaira(lastCompleted.agreedPriceMinor)}` : ""}</Text>
            </View>
            <AppButton label="Rebook" compact variant="secondary" onPress={() => startCompose(lastCompleted.serviceId)} />
          </View>
        ) : null}

        {lastCompleted && !routineHintDismissed ? (
          <View style={styles.routineHintCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.routineHintTitle}>Need help regularly?</Text>
              <Text style={styles.routineHintText}>Set a schedule for laundry, cleaning or other repeat services. Pause it whenever you need.</Text>
              <Pressable accessibilityRole="button" onPress={() => { setActivitySection("routines"); setView("requests"); }}><Text style={styles.linkText}>Set up regular help <Ionicons name="arrow-forward" size={12} /></Text></Pressable>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss regular help suggestion" onPress={() => setRoutineHintDismissed(true)} style={styles.routineHintDismiss}><Ionicons name="close" size={16} color={C.secondary} /></Pressable>
          </View>
        ) : null}
      </ScrollView>
    );
  };

  const activitySegmentControl = () => (
    <View style={styles.activitySegments}>
      {(["requests", "routines"] as const).map((section) => (
        <Pressable accessibilityRole="button" accessibilityState={{ selected: activitySection === section }} key={section} onPress={() => setActivitySection(section)} style={[styles.activitySegment, activitySection === section && styles.activitySegmentActive]}>
          <Text style={[styles.activitySegmentText, activitySection === section && styles.activitySegmentTextActive]}>{section === "requests" ? "Requests" : "Routines"}</Text>
        </Pressable>
      ))}
    </View>
  );

  const startRoutineTemplate = (serviceId: string, title: string, frequency: string, addressOverride?: string) => {
    const firstRun = new Date();
    firstRun.setDate(firstRun.getDate() + 1);
    firstRun.setHours(10, 0, 0, 0);
    setEditingRoutine({
      id: "template-" + serviceId + "-" + Date.now().toString(36), serviceId, title,
      address: addressOverride || state.savedAddresses[0] || "", frequency,
      nextDate: firstRun.toLocaleDateString("en-NG"), scheduledAt: firstRun.toISOString(), active: true,
    });
    setReturnTab("requests");
    setActivitySection("routines");
    setView("routine-compose");
  };

  const customerRequests = () => {
    const items = state.requests.filter((item) => requestFilter === "active"
      ? !["completed", "cancelled"].includes(item.status)
      : item.status === requestFilter);
    const templates = [
      { serviceId: "cleaning", title: "Weekly cleaning", frequency: "Weekly", subtitle: "A regular home clean" },
      { serviceId: "gas", title: "Monthly gas refill", frequency: "Monthly", subtitle: "Keep your cylinder topped up" },
      { serviceId: "laundry", title: "Fortnightly ironing", frequency: "Every 2 weeks", subtitle: "Fresh clothes, on a schedule" },
    ];
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <ScreenHeading title="Your requests" subtitle="Track jobs you’ve requested and manage regular routines." right={<IconButton icon="add" label="Create a new request" onPress={() => startCompose(null)} />} />
        {activitySegmentControl()}
        {activitySection === "requests" ? <>
          <View style={styles.filterRow}>
            {(["active", "completed", "cancelled"] as const).map((filter) => (
              <Pressable accessibilityRole="button" accessibilityState={{ selected: requestFilter === filter }} key={filter} onPress={() => setRequestFilter(filter)} style={[styles.filterChip, requestFilter === filter && styles.filterChipActive]}>
                <Text style={[styles.filterText, requestFilter === filter && styles.filterTextActive]}>{filter === "active" ? "Active" : filter === "completed" ? "Completed" : "Cancelled"}</Text>
              </Pressable>
            ))}
          </View>
          {items.length ? items.map((request) => {
            const complete = request.status === "completed";
            const active = !complete && request.status !== "cancelled";
            const helperName = request.helperName?.trim();
            return <View accessibilityLabel={displayRequestTitle(request)} key={request.id} style={styles.activityRequestCard}>
              <View style={styles.requestCardTop}><ServiceIcon service={serviceFor(request.serviceId)} size={23} /><StatusPill status={request.status} /></View>
              <Text style={styles.cardTitle}>{displayRequestTitle(request)}</Text>
              <Text style={styles.activityRequestMeta}>{request.preferredWindow === "As soon as available" ? "ASAP" : request.preferredWindow} · {request.requestedOn}</Text>
              <View style={styles.activityAddressRow}><Ionicons name="location-outline" size={15} color={C.secondary} /><Text numberOfLines={2} style={styles.activityAddressText}>{request.address}</Text></View>
              {helperName && request.helperId ? <View style={styles.activityHelperRow}><Avatar initials={displayPersonInitials(helperName, "H")} /><View style={{ flex: 1 }}><Text style={styles.activityHelperName}>{displayPersonName(helperName, "Assigned helper")}</Text><Text style={styles.activityHelperMeta}>Assigned helper</Text></View><View style={styles.activityVerified}><Ionicons name="shield-checkmark" size={13} color={C.primary} /><Text style={styles.activityVerifiedText}>Verified</Text></View></View> : active ? <Text style={styles.activityMatchingText}>{request.status === "matching" ? "Matching with approved helpers nearby" : "Your service is underway"}</Text> : null}
              <View style={styles.activityCardActions}>
                {active ? <AppButton label="Track" icon="navigate-outline" compact onPress={() => openDetail(request, "requests")} /> : null}
                {request.status === "matching" ? <AppButton label="Cancel" variant="secondary" compact onPress={() => cancelRequest(request)} /> : null}
                {complete ? <><AppButton label="Rebook" icon="repeat-outline" compact variant="secondary" onPress={() => startCompose(request.serviceId)} /><Pressable accessibilityRole="button" onPress={() => openReview(request)} style={styles.activityRateAction}><Ionicons name="star-outline" size={14} color={C.primary} /><Text style={styles.activityRateText}>Rate</Text></Pressable></> : null}
                {!active && !complete ? <Pressable accessibilityRole="button" onPress={() => openDetail(request, "requests")} style={styles.activityDetailsAction}><Text style={styles.activityRateText}>View details</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable> : null}
              </View>
            </View>;
          }) : <EmptyState icon="file-tray-outline" title="No requests yet" detail="Your first request takes only a moment. Choose a service and we'll find nearby help." action="Request a service" onAction={() => startCompose(null)} />}
        </> : <>
          <View style={styles.infoStrip}><Ionicons name="repeat-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>Each visit is still matched to an available helper. Pause a routine any time.</Text></View>
          {state.routines.length ? <><SectionHeading title="Your routines" />{state.routines.map((routine) => <RoutineCard key={routine.id} routine={routine} onToggle={() => setState((previous) => ({ ...previous, routines: previous.routines.map((item) => item.id === routine.id ? { ...item, active: !item.active } : item) }))} onEdit={() => openRoutineEditor(routine)} onDelete={() => deleteRoutine(routine)} />)}</> : <View style={styles.routineEmptyCard}><View style={styles.routineEmptyIcon}><Ionicons name="repeat-outline" size={25} color={C.primary} /></View><Text style={styles.cardTitle}>No routines yet</Text><Text style={styles.cardSub}>Start with a regular service and adjust the schedule later.</Text></View>}
          <SectionHeading title="Quick start" action="Pick one, adjust later" />
          {templates.map((template) => <Pressable accessibilityRole="button" key={template.title} onPress={() => startRoutineTemplate(template.serviceId, template.title, template.frequency)} style={({ pressed }) => [styles.routineTemplateCard, pressed && styles.pressed]}>
            <ServiceIcon service={serviceFor(template.serviceId)} size={22} />
            <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{template.title}</Text><Text style={styles.rowSub}>{template.subtitle} · {template.frequency}</Text></View>
            <View style={styles.routineStartPill}><Text style={styles.routineStartText}>Start</Text></View>
          </Pressable>)}
          <AppButton label="Create custom routine" icon="add" variant="secondary" onPress={() => { setEditingRoutine(null); setReturnTab("requests"); setView("routine-compose"); }} />
        </>}
      </ScrollView>
    );
  };

  const customerRoutines = () => (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      <ScreenHeading title="Regular help" subtitle="Schedule services you need again and again." />
      <View style={styles.infoStrip}><Ionicons name="repeat-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>A routine is a schedule. Each visit is still matched to an available helper.</Text></View>
      {state.routines.length ? state.routines.map((routine) => <RoutineCard key={routine.id} routine={routine} onToggle={() => setState((previous) => ({ ...previous, routines: previous.routines.map((item) => item.id === routine.id ? { ...item, active: !item.active } : item) }))} onEdit={() => openRoutineEditor(routine)} onDelete={() => deleteRoutine(routine)} />) : <EmptyState icon="repeat-outline" title="No routines yet" detail="Create a schedule for regular household help." action="Create a routine" onAction={() => { setEditingRoutine(null); setReturnTab("requests"); setView("routine-compose"); }} />}
    </ScrollView>
  );

  const customerInbox = () => {
    const remoteCases = state.supportCases.filter((item) => /^[0-9a-f-]{36}$/i.test(item.id));
    const selectedCaseId = activeSupportCaseId && remoteCases.some((item) => item.id === activeSupportCaseId) ? activeSupportCaseId : remoteCases[0]?.id ?? null;
    const liveMessages = selectedCaseId ? remoteSupportMessages.filter((message) => message.case_id === selectedCaseId) : [];
    const topicOptions = ["Payment issue", "Change my request", "Report a helper", "Something else"];
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <ScreenHeading title="Messages" subtitle="Stay in touch about your services and get support." />
        <View style={styles.messageSegments}>
          {(["all", "chats", "support"] as const).map((filter) => <Pressable accessibilityRole="button" accessibilityState={{ selected: messageFilter === filter }} key={filter} onPress={() => setMessageFilter(filter)} style={[styles.messageSegment, messageFilter === filter && styles.messageSegmentActive]}><Text style={[styles.messageSegmentText, messageFilter === filter && styles.messageSegmentTextActive]}>{filter === "all" ? "All" : filter === "chats" ? "Helpers" : "Support"}</Text></Pressable>)}
        </View>
        {messageFilter !== "support" ? <RequestChatsList chats={requestChats} loading={requestChatsLoading} onRefresh={() => { void refreshRequestChats(); }} onOpen={(offerId) => { void openRequestChat(offerId); }} /> : null}
        {messageFilter !== "chats" ? <>
          <SectionHeading title="Support" />
          <Text style={styles.messageSectionSub}>Support is separate from your private chats with helpers.</Text>
          <View style={styles.supportTopicsGrid}>{topicOptions.map((topic) => <Pressable accessibilityRole="button" key={topic} onPress={() => { setSupportTopicDraft(topic + ": "); setMessageFilter("support"); }} style={styles.supportTopicChip}><Text style={styles.supportTopicText}>{topic}</Text><Ionicons name="chevron-forward" size={13} color={C.primary} /></Pressable>)}</View>
          {remoteCases.length ? <>
            <SectionHeading title="Your support cases" />
            {remoteCases.map((item) => {
              const request = state.requests.find((candidate) => candidate.id === item.requestId);
              const selected = item.id === selectedCaseId;
              return <Pressable accessibilityRole="button" key={item.id} onPress={() => setActiveSupportCaseId(item.id)} style={({ pressed }) => [styles.supportCaseCard, pressed && styles.pressed, selected && styles.supportCaseSelected]}>
                <View style={{ flex: 1 }}><Text style={styles.cardTitle}>{item.category.replaceAll("_", " ")}</Text><Text style={styles.cardSub}>{request?.taskTitle ?? (item.requestId || "General support")}</Text><Text style={styles.smallMuted}>Created {formatTime(item.createdAt)} · {item.status.replaceAll("_", " ")}</Text></View>
                <Ionicons name={selected ? "chevron-down" : "chevron-forward"} size={17} color={C.subtle} />
              </Pressable>;
            })}
          </> : null}
          <View style={styles.supportConversationHeader}><Text style={styles.sectionTitle}>{selectedCaseId ? "Support conversation" : "Start a support conversation"}</Text><View style={styles.supportOnlinePill}><View style={styles.supportOnlineDot} /><Text style={styles.supportOnlineText}>Support</Text></View></View>
          {liveMessages.map((message) => <View key={message.id} style={[styles.supportMessageBubble, message.author_id === currentAuthUserId && styles.supportMessageMine]}><Text style={styles.supportMessageAuthor}>{message.author_id === currentAuthUserId ? "You" : "Support"} · {new Date(message.created_at).toLocaleString()}</Text><Text style={styles.supportMessageText}>{message.body}</Text></View>)}
          {!liveMessages.length ? <Text style={styles.messageSectionSub}>{selectedCaseId ? "No messages in this case yet. Send the support team a message below." : "Send your first message to create a support case."}</Text> : null}
          <SupportComposer initialMessage={supportTopicDraft} onMessageConsumed={() => setSupportTopicDraft("")} onSend={(message) => { void sendSupportInboxMessage(message); }} />
          <Text style={styles.formFootnote}>Helper conversations stay inside the app. Support messages are handled separately by the Neighbourhood Help support team.</Text>
        </> : null}
      </ScrollView>
    );
  };

  const helperHome = () => {
    if (helperSessionStatus === "loading" || helperSessionStatus === "unknown") return <View style={styles.flex}><BackHeader title="Helper workspace" onBack={goBack} /><View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Checking your helper approval and live job access…</Text></View></View>;
    if (helperSessionStatus === "ready" && remoteHelperWork) return <LiveHelperWorkspaceScreen section="all" helperName={displayPersonName(state.helperApplication?.fullName || state.customerName)} work={remoteHelperWork} onRefresh={() => { void refreshLiveHelperWork(); }} onAvailability={changeHelperAvailability} onRespond={handleHelperOffer} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAdvance={handleHelperAdvance} onConfirm={handleHelperCompletion} />;
    if (helperSessionStatus === "blocked") return <View style={styles.flex}><BackHeader title="Helper workspace" onBack={goBack} /><View style={styles.subPageContent}><View style={styles.infoStrip}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>Live helper access is protected by identity, profile and phone verification.</Text></View><Text style={styles.formTitle}>Not ready for live jobs yet</Text><Text style={styles.formSubtitle}>{helperSessionMessage || "Your helper account has not passed all required checks."}</Text><AppButton label="Check again" icon="refresh-outline" onPress={() => { void refreshLiveHelperWork(); }} /><AppButton label="View helper application" variant="secondary" onPress={() => setView(state.helperApplication ? "application-status" : "helper-application-edit")} /></View></View>;
    const jobs = state.requests.filter((item) => item.helperId === currentHelper.id && !["completed", "cancelled"].includes(item.status));
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.infoStrip}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>DEMO PREVIEW · This sample helper is not a real approved account and cannot receive live jobs.</Text></View>
        <View style={styles.homeTopRow}>
          <View style={{ flex: 1 }}><Text style={styles.eyebrow}>HELPER WORKSPACE · PREVIEW</Text><Text style={styles.homeTitle}>Hello, {displayPersonName(currentHelper.name, "Helper").split(" ")[0]}</Text><Text style={styles.homeSub}>Ready to help your neighbourhood?</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Open helper profile" onPress={() => setView("you")} style={({ pressed }) => [pressed && styles.pressed]}><Avatar initials={currentHelper.initials} /></Pressable>
        </View>
        <View style={styles.helperStatusCard}>
          <View style={styles.helperStatusTop}>
            <View style={{ flex: 1 }}><Text style={styles.helperStatusTitle}>{state.helperOnline ? "Marked online · Preview" : "You're offline"}</Text><Text style={styles.helperStatusSub}>{state.helperOnline ? "This sample workspace cannot receive real customer jobs." : "Your sample availability is paused."}</Text></View>
            <Switch accessibilityLabel="Helper availability" value={state.helperOnline} onValueChange={(value) => setState((previous) => ({ ...previous, helperOnline: value }))} trackColor={{ false: "#D6DDD7", true: "#A6CDB8" }} thumbColor={state.helperOnline ? C.primary : "#FFFFFF"} />
          </View>
          <View style={styles.helperStats}>
            <View><Text style={styles.helperStatValue}>{jobs.length}</Text><Text style={styles.helperStatLabel}>Active jobs</Text></View><View style={styles.statDivider} />
            <View><Text style={styles.helperStatValue}>{currentHelper.completedJobs}</Text><Text style={styles.helperStatLabel}>Completed</Text></View><View style={styles.statDivider} />
            <View><Text style={styles.helperStatValue}>{currentHelper.rating.toFixed(1)} ★</Text><Text style={styles.helperStatLabel}>Rating</Text></View>
          </View>
        </View>
        <SectionHeading title="Requests near you" action="See all" onAction={() => setView("requests")} />
        {!state.helperOnline ? <EmptyState icon="pause-circle-outline" title="You're offline" detail="Turn your status on when you're ready to receive work." /> : eligibleRequests.length ? eligibleRequests.slice(0, 3).map((request) => <HelperRequestCard key={request.id} request={request} onPress={() => openDetail(request, "home")} />) : <EmptyState icon="file-tray-outline" title="No new requests" detail="Matching requests appear here when they fit your services and area." />}
        <SectionHeading title="Your active jobs" action="View jobs" onAction={() => setView("jobs")} />
        {jobs.length ? jobs.slice(0, 2).map((request) => <HelperRequestCard key={request.id} request={request} onPress={() => openDetail(request, "home")} />) : <View style={styles.simpleCard}><Text style={styles.cardSub}>Accepted jobs will appear here.</Text></View>}
      </ScrollView>
    );
  };

  const helperRequests = () => {
    if (helperSessionStatus === "ready" && remoteHelperWork) return <LiveHelperWorkspaceScreen section="offers" helperName={displayPersonName(state.helperApplication?.fullName || state.customerName)} work={remoteHelperWork} onRefresh={() => { void refreshLiveHelperWork(); }} onAvailability={changeHelperAvailability} onRespond={handleHelperOffer} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAdvance={handleHelperAdvance} onConfirm={handleHelperCompletion} />;
    if (helperSessionStatus === "blocked") return <View style={styles.flex}><BackHeader title="Available requests" onBack={goBack} /><View style={styles.subPageContent}><Text style={styles.formTitle}>Live offers unavailable</Text><Text style={styles.formSubtitle}>{helperSessionMessage}</Text><AppButton label="Refresh eligibility" onPress={() => { void refreshLiveHelperWork(); }} /></View></View>;
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      <View style={styles.infoStrip}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>DEMO PREVIEW · These sample requests are stored on this device. They are not live customer assignments.</Text></View>
      <ScreenHeading title="Available requests" subtitle="Sample requests are shown for exploring the helper workflow. Live offers require a verified helper account." />
      {!state.helperOnline ? <EmptyState icon="pause-circle-outline" title="You're offline" detail="Turn your availability on from the Home tab." /> : eligibleRequests.length ? eligibleRequests.map((request) => <HelperRequestCard key={request.id} request={request} onPress={() => openDetail(request, "requests")} />) : <EmptyState icon="search-outline" title="No matching requests yet" detail="New requests appear when your service, area and capacity match." />}
    </ScrollView>;
  };

  const helperJobs = () => {
    if (helperSessionStatus === "ready" && remoteHelperWork) return <LiveHelperWorkspaceScreen section="all" helperName={displayPersonName(state.helperApplication?.fullName || state.customerName)} work={remoteHelperWork} onRefresh={() => { void refreshLiveHelperWork(); }} onAvailability={changeHelperAvailability} onRespond={handleHelperOffer} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAdvance={handleHelperAdvance} onConfirm={handleHelperCompletion} />;
    if (helperSessionStatus === "blocked") return <View style={styles.flex}><BackHeader title="My jobs" onBack={goBack} /><View style={styles.subPageContent}><Text style={styles.formTitle}>Live jobs unavailable</Text><Text style={styles.formSubtitle}>{helperSessionMessage}</Text><AppButton label="Refresh eligibility" onPress={() => { void refreshLiveHelperWork(); }} /></View></View>;
    const jobs = state.requests.filter((item) => item.helperId === currentHelper.id && item.status !== "cancelled");
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}><View style={styles.infoStrip}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>DEMO PREVIEW · Sample offers and jobs are stored only on this device.</Text></View><ScreenHeading title="Jobs" subtitle="Incoming requests and work you've accepted." /><SectionHeading title="New requests" />{!state.helperOnline ? <EmptyState icon="pause-circle-outline" title="You're offline" detail="Turn your status on from the Home tab." /> : eligibleRequests.length ? eligibleRequests.map((request) => <HelperRequestCard key={request.id} request={request} onPress={() => openDetail(request, "jobs")} />) : <EmptyState icon="search-outline" title="No new requests" detail="Matching offers appear when your services and area fit." />}<SectionHeading title="Active jobs" />{jobs.length ? jobs.map((request) => <HelperRequestCard key={request.id} request={request} onPress={() => openDetail(request, "jobs")} />) : <EmptyState icon="briefcase-outline" title="No active jobs" detail="Accepted requests will appear here." />}<SectionHeading title="Customer messages" action="View all" onAction={() => setView("inbox")} /><RequestChatsList chats={requestChats} loading={requestChatsLoading} onRefresh={() => { void refreshRequestChats(); }} onOpen={(offerId) => { void openRequestChat(offerId); }} /></ScrollView>;
  };

  const customerYou = () => {
    const spentMinor = state.requests.filter((item) => item.paymentState === "paid")
      .reduce((total, item) => total + (item.agreedPriceMinor ?? 0), 0);
    const accountName = displayPersonName(state.customerName);
    const initials = displayPersonInitials(accountName);
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      <View style={styles.accountProfileHeader}>
        <View style={styles.accountProfileAvatar}><Text style={styles.accountProfileInitials}>{initials || "N"}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.accountGreeting}>{currentAuthUserId ? "YOUR ACCOUNT" : "PREVIEW ACCOUNT"}</Text>
          <Text style={styles.accountProfileName}>{accountName}</Text>
          <Text style={styles.accountProfileContact}>{state.phone || "Phone number not added"}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Edit personal details" onPress={() => { setReturnTab("you"); setView("profile-edit"); }} style={styles.accountEditButton}><Ionicons name="create-outline" size={18} color={C.primary} /></Pressable>
      </View>
      <View style={styles.accountStatsCard}>
        <View style={styles.accountStat}><Text style={styles.accountStatValue}>{state.requests.length}</Text><Text style={styles.accountStatLabel}>Requests</Text></View>
        <View style={styles.accountStatDivider} />
        <View style={styles.accountStat}><Text style={styles.accountStatValue}>{state.savedAddresses.length}</Text><Text style={styles.accountStatLabel}>Saved places</Text></View>
        <View style={styles.accountStatDivider} />
        <View style={styles.accountStat}><Text style={[styles.accountStatValue, { fontSize: 14 }]}>{formatNaira(spentMinor)}</Text><Text style={styles.accountStatLabel}>Spent</Text></View>
      </View>

      <Pressable accessibilityRole="button" onPress={() => { setReturnTab("you"); setView(state.helperApplication ? (state.helperApplication.remoteStatus === "more_information_required" ? "helper-application-edit" : "application-status") : "helper-application-edit"); }} style={({ pressed }) => [styles.accountHelperBanner, pressed && styles.pressed]}>
        <View style={styles.accountHelperIcon}><Ionicons name="briefcase-outline" size={23} color={C.ink} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.accountHelperTitle}>Earn with Neighbourhood Help</Text>
          <Text style={styles.accountHelperDescription}>{state.helperApplication ? "View your helper application and verification status." : "Become a helper in your area and earn from local jobs."}</Text>
          <Text style={styles.accountHelperAction}>{state.helperApplication ? "View application" : "Become a helper"} <Ionicons name="arrow-forward" size={13} color={C.ink} /></Text>
        </View>
        <Ionicons name="people-outline" size={27} color={C.ink} />
      </Pressable>

      <Text style={styles.accountGroupLabel}>ACCOUNT</Text>
      <View style={styles.accountMenuGroup}>
        <MenuRow icon="person-outline" title="Personal details" detail={state.email || "Name, phone number and email"} onPress={() => { setReturnTab("you"); setView("profile-edit"); }} />
        <MenuRow icon="location-outline" title="Saved addresses" detail={`${state.savedAddresses.length} saved location${state.savedAddresses.length === 1 ? "" : "s"}`} onPress={() => { setReturnTab("you"); setView("addresses"); }} />
        <MenuRow icon="card-outline" title="Payments & receipts" detail="Payment status and completed service receipts" onPress={() => { setReturnTab("you"); setView("payments"); }} />
        <MenuRow icon="notifications-outline" title="Notifications" detail="Request updates and reminders" onPress={() => { setReturnTab("you"); setView("notification-settings"); }} />
      </View>

      <Text style={styles.accountGroupLabel}>HELP AND SAFETY</Text>
      <View style={styles.accountMenuGroup}>
        <MenuRow icon="help-circle-outline" title="Help Centre" detail="Get help with a request or your account" onPress={() => { setReturnTab("you"); setView("help-centre"); }} />
        <MenuRow icon="shield-checkmark-outline" title="Trust and safety" detail="Verification, privacy and safe service handoff" onPress={() => { setReturnTab("you"); setView("trust-safety"); }} />
        <MenuRow icon="lock-closed-outline" title="Data and privacy" detail="Your data and account controls" onPress={() => { setReturnTab("you"); setView("privacy-data"); }} />
      </View>
      <View style={styles.accountSwitchCard}>
        <View style={styles.accountSwitchIcon}><Ionicons name="briefcase-outline" size={20} color={C.primary} /></View>
        <View style={{ flex: 1 }}><Text style={styles.rowTitle}>Helper workspace</Text><Text style={styles.rowSub}>Switch to the helper side of the app.</Text></View>
        <AppButton label="Switch" onPress={() => switchMode("helper")} compact variant="secondary" />
      </View>
      <Pressable accessibilityRole="button" onPress={signOut} style={styles.accountSignOut}><Ionicons name="log-out-outline" size={18} color={C.danger} /><Text style={styles.accountSignOutText}>Sign out</Text></Pressable>
    </ScrollView>;
  };

  const helperYou = () => {
    const isLiveApproved = helperSessionStatus === "ready" && Boolean(remoteHelperWork);
    const isLiveBlocked = helperSessionStatus === "blocked";
    const displayName = displayPersonName(isLiveApproved ? (state.helperApplication?.fullName || state.customerName) : currentHelper.name, "Helper");
    const liveAvailability = remoteHelperWork?.availability_state;
    const availabilityLabel = isLiveApproved ? (liveAvailability === "online" ? "Online and receiving eligible offers" : liveAvailability === "busy" ? "At active job capacity" : "Offline") : isLiveBlocked ? "Unavailable until verification is complete" : state.helperOnline ? "Demo preview · online" : "Demo preview · offline";
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <ScreenHeading title="Helper profile" subtitle="Your work profile and verification status." />
        <View style={styles.profileCard}><Avatar initials={displayName.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase()} /><View style={{ flex: 1 }}><Text style={styles.profileName}>{displayName}</Text><Text style={styles.rowSub}>{isLiveApproved ? (state.helperApplication?.services.map((id) => serviceFor(id).shortName).join(", ") || "Approved helper") : currentHelper.specialty}</Text><Text style={styles.memberLabel}>{isLiveApproved ? "LIVE VERIFIED HELPER" : isLiveBlocked ? "VERIFICATION REQUIRED" : "DEMO PROFILE ONLY"}</Text></View></View>
        {isLiveApproved ? <View style={styles.infoStrip}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>Your live helper access has passed the server's approval, photo and phone checks.</Text></View> : <View style={styles.infoStrip}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>{isLiveBlocked ? helperSessionMessage : "This is sample helper data only. It is not approved for real work."}</Text></View>}
        {state.helperApplication ? <MenuRow icon="clipboard-outline" title="Application status" detail={state.helperApplication.remoteStatus?.replaceAll("_", " ") ?? "Local preview application"} onPress={openApplicationStatus} /> : null}
        <MenuRow icon="phone-portrait-outline" title="Verify phone number" detail="Required before receiving live customer requests" onPress={() => { setReturnTab("you"); setView("helper-phone-verification"); }} />
        <MenuRow icon="create-outline" title="Edit work profile" detail="The live helper profile is managed after reviewer approval." onPress={() => { setReturnTab("you"); setView("helper-profile-edit"); }} />
        <MenuRow icon="briefcase-outline" title="Services" detail={isLiveApproved ? (state.helperApplication?.services.map((id) => serviceFor(id).shortName).join(", ") || "Approved services") : currentHelper.services.map((id) => serviceFor(id).shortName).join(", ")} onPress={() => { setReturnTab("you"); setView("helper-profile-edit"); }} />
        <MenuRow icon="location-outline" title="Service areas" detail={isLiveApproved ? (state.helperApplication?.areas.join(", ") || "Approved areas") : currentHelper.areas.join(", ")} onPress={() => { setReturnTab("you"); setView("helper-profile-edit"); }} />
        <MenuRow icon="settings-outline" title="Availability" detail={availabilityLabel} onPress={() => { if (isLiveApproved) void changeHelperAvailability(liveAvailability !== "online"); else if (!isLiveBlocked) setState((previous) => ({ ...previous, helperOnline: !previous.helperOnline })); else Alert.alert("Verification required", helperSessionMessage); }} />
        <MenuRow icon="notifications-outline" title="Notifications" detail="Matching offers and active job updates" onPress={() => { setReturnTab("you"); setView("notifications"); }} />
        <MenuRow icon="calendar-outline" title="Working hours" detail={state.helperAvailabilitySchedule.days.length ? state.helperAvailabilitySchedule.days.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(" · ") + " · " + state.helperAvailabilitySchedule.startTime + "–" + state.helperAvailabilitySchedule.endTime : "No working days selected"} onPress={() => { setReturnTab("you"); setView("helper-schedule"); }} />
        <MenuRow icon="wallet-outline" title="Earnings & payouts" detail="Payouts are not connected yet" onPress={() => setView("earnings")} />
        <MenuRow icon="help-circle-outline" title="Help Centre" detail="Helper guidance and common questions" onPress={() => { setReturnTab("you"); setView("help-centre"); }} />
        <MenuRow icon="shield-checkmark-outline" title="Trust and safety" detail="Location, customer privacy and job completion" onPress={() => { setReturnTab("you"); setView("trust-safety"); }} />
        <MenuRow icon="lock-closed-outline" title="Data & privacy" detail="What stays on this device and how to clear it" onPress={() => { setReturnTab("you"); setView("privacy-data"); }} />
        <View style={styles.modeCard}><View style={styles.modeIcon}><Ionicons name="person-outline" size={21} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={styles.cardTitle}>Customer view</Text><Text style={styles.rowSub}>Return to the customer app.</Text></View><AppButton label="Switch" onPress={() => switchMode("customer")} compact variant="secondary" /></View>
        <MenuRow icon="log-out-outline" title="Sign out" detail="Return to the welcome screen" onPress={signOut} />
        <Text style={styles.versionText}>Neighbourhood Help · Mobile preview 1.0</Text>
      </ScrollView>
    );
  };

  let body: React.ReactNode = null;
  if (view === "home") body = state.mode === "customer" ? customerHome() : helperHome();
  else if (view === "requests") body = state.mode === "customer" ? customerRequests() : helperRequests();
  else if (view === "routines") body = customerRequests();
  else if (view === "inbox") body = state.mode === "customer" ? customerInbox() : <View style={styles.flex}><BackHeader title="Messages" onBack={() => setView("jobs")} /><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}><ScreenHeading title="Customer messages" subtitle="Keep service conversations and updates together." /><RequestChatsList chats={requestChats} loading={requestChatsLoading} onRefresh={() => { void refreshRequestChats(); }} onOpen={(offerId) => { void openRequestChat(offerId); }} /></ScrollView></View>;
  else if (view === "request-chat") body = <RequestChatScreen chat={activeRequestChat} messages={activeRequestChatMessages} loading={requestChatLoading} sending={requestChatSending} currentUserId={currentAuthUserId} onBack={() => setView(requestChatReturnView)} onRefresh={() => { void refreshActiveRequestChat(); }} onSend={sendRequestChatText} onRealtimeMessage={(message) => setActiveRequestChatMessages((previous) => { const index = previous.findIndex((item) => item.id === message.id); if (index < 0) return [...previous,message]; const next = [...previous]; next[index] = message; return next; })} onAcceptPrice={acceptPriceInChat} onCounterPrice={counterPriceInChat} />;
  else if (view === "jobs") body = helperJobs();
  else if (view === "you") body = state.mode === "customer" ? customerYou() : helperYou();
  else if (view === "all-services") body = allServicesScreen();
  else if (view === "compose") body = <ComposeScreen initialServiceId={selectedServiceId} addresses={state.savedAddresses} area={state.area} liveAccount={Boolean(currentAuthUserId)} onBack={goBack} onCreate={createRequest} />;
  else if (view === "routine-compose") body = <RoutineComposeScreen routine={editingRoutine} addresses={state.savedAddresses} liveAccount={Boolean(currentAuthUserId)} onBack={() => { setEditingRoutine(null); goBack(); }} onSave={saveRoutine} />;
  else if (view === "notification-settings") body = <NotificationPreferencesScreen preferences={state.notificationPreferences} onBack={goBack} onChange={(preferences) => { void saveNotificationPreferences(preferences); }} />;
  else if (view === "trust-safety") body = <TrustSafetyScreen onBack={goBack} onContactSupport={openSupport} onCallSupport={() => { void callOfficialSupport(); }} />;
  else if (view === "helper-phone-verification") body = <HelperPhoneVerificationScreen phone={state.helperApplication?.phone ?? state.phone} onBack={goBack} onVerified={() => { void refreshLiveHelperWork(); setView("you"); }} />;
  else if (view === "operations-dashboard") body = <OperationsReviewDashboardScreen queue={reviewQueue} loading={reviewQueueLoading} error={reviewQueueError} onBack={goBack} onRefresh={() => { void loadReviewQueue(); }} onOpenEvidence={openReviewerEvidence} onReviewEvidence={(id, decision) => { void decideEvidence(id, decision); }} onDecideApplication={(id, decision) => { void decideApplication(id, decision); }} onOpenAdmin={openAdminWorkspace} />;
  else if (view === "admin-services") body = <AdminServicesScreen onBack={goBack} />;
  else if (view === "operations-preview") body = <OperationsPreviewScreen section={operationsSection} onSectionChange={setOperationsSection} requests={state.requests} application={state.helperApplication} supportCases={state.supportCases} onBack={() => { setState((previous) => ({ ...previous, entryCompleted: false })); setView("home"); }} />;
  else if (view === "privacy-data") body = <PrivacyDataScreen authenticated={Boolean(currentAuthUserId)} onBack={goBack} onClear={() => Alert.alert("Reset to sample data?", "This resets only the local demo profile and its sample activity. It does not delete a signed-in online account.", [{ text: "Keep my changes", style: "cancel" }, { text: "Reset preview", style: "destructive", onPress: () => { setState(INITIAL_STATE); setView("home"); setTrackingEnabled(false); setTrackingRequestId(null); setSelectedRequestId(null); } }])} />;
  else if (view === "request-detail" && selectedRequest) body = state.mode === "customer"
    ? <CustomerRequestDetail request={selectedRequest} remote={!selectedRequest.id.startsWith("NH-")} completionCode={completionCodes[selectedRequest.id]?.code} completionCodeExpiresAt={completionCodes[selectedRequest.id]?.expiresAt} completionCodeLoading={completionCodeLoading} onIssueCompletionCode={() => { void issueCompletionCode(selectedRequest); }} onRefreshStatus={() => { void refreshCustomerRequestStatus(selectedRequest); }} helper={HELPERS.find((item) => item.id === selectedRequest.helperId)} review={state.reviews.find((item) => item.requestId === selectedRequest.id)} supportCase={state.supportCases.find((item) => item.requestId === selectedRequest.id)} negotiation={priceNegotiations[selectedRequest.id] ?? null} negotiationLoading={priceNegotiationLoading} onRefreshNegotiation={() => { void refreshPriceNegotiation(selectedRequest.id); }} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAcceptPrice={(offerId) => acceptPriceForCustomerRequest(selectedRequest.id, offerId)} onCounterPrice={(offerId, amountMinor) => counterPriceForCustomerRequest(selectedRequest.id, offerId, amountMinor)} chatOfferId={requestChats.find((chat) => chat.request_id === selectedRequest.id)?.request_offer_id} onReportIssue={() => openIssueReport(selectedRequest)} onBack={goBack} onDirections={() => openDirections(selectedRequest)} onConfirm={() => confirmCompletion(selectedRequest)} onCancel={() => cancelRequest(selectedRequest)} onReview={() => openReview(selectedRequest)} onSupport={openSupport} onPay={() => { setReturnTab("requests"); setView("payments"); }} onCallHelper={() => { const phone = selectedRequest.helperPhone; if (!phone) return; void Linking.openURL(`tel:${phone}`).catch(() => Alert.alert("Call unavailable", "Your device could not open the phone dialler.")); }} onSafety={() => { setReturnTab("request-detail"); setView("trust-safety"); }} onMakeRoutine={() => { const title = "Weekly " + serviceFor(selectedRequest.serviceId).shortName.toLowerCase(); startRoutineTemplate(selectedRequest.serviceId, title, "Weekly", selectedRequest.address); }} />
    : <HelperJobDetail request={selectedRequest} helper={currentHelper} onBack={goBack} onAccept={() => acceptRequest(selectedRequest)} onDecline={() => declineRequest(selectedRequest.id)} onAdvance={() => advanceJob(selectedRequest)} onShareLocation={() => locateAndShare(selectedRequest)} onStopLocation={() => stopLocationSharing(selectedRequest)} onMoveDemo={() => moveDemoRoute(selectedRequest)} onDirections={() => openDirections(selectedRequest)} onSupport={openSupport} />;
  else if (view === "notifications") body = <NotificationsScreen onBack={goBack} onPreferences={() => { setReturnTab("notifications"); setView("notification-settings"); }} onOpenRequest={(request) => openDetail(request, "notifications")} requests={state.requests} routines={state.routines} preferences={state.notificationPreferences} remoteNotifications={remoteNotifications} loadingRemote={notificationsLoading} onOpenRemote={(notification) => { void openRemoteNotification(notification); }} onMarkAllRead={() => { void markAllRemoteNotificationsRead(); }} />;
  else if (view === "addresses") body = <AddressesScreen addresses={state.savedAddresses} onBack={goBack} onAdd={(address) => setState((previous) => ({ ...previous, savedAddresses: [...previous.savedAddresses, address] }))} onUpdate={(oldAddress, nextAddress) => setState((previous) => ({ ...previous, savedAddresses: previous.savedAddresses.map((item) => item === oldAddress ? nextAddress : item) }))} onSetDefault={(address) => setState((previous) => ({ ...previous, savedAddresses: [address, ...previous.savedAddresses.filter((item) => item !== address)] }))} onRemove={(address) => setState((previous) => ({ ...previous, savedAddresses: previous.savedAddresses.filter((item) => item !== address) }))} />;
  else if (view === "profile-edit") body = <ProfileEditScreen name={displayPersonName(state.customerName)} email={state.email} phone={state.phone} onBack={goBack} onSave={(name, email, phone) => { setState((previous) => ({ ...previous, customerName: name, email, phone })); setView("you"); }} />;
  else if (view === "helper-profile-edit") body = <HelperProfileEditScreen helper={currentHelper} onBack={goBack} onSave={(profile) => { setState((previous) => ({ ...previous, helperProfile: { ...currentHelper, ...profile } })); setView("you"); Alert.alert("Work profile updated", "Your local helper preview profile has been saved."); }} />;
  else if (view === "application-status" && state.helperApplication) body = <HelperApplicationStatusScreen application={state.helperApplication} onBack={goBack} onEdit={() => setView("helper-application-edit")} onPreviewHelper={previewApprovedHelperDemo} />;
  else if (view === "helper-application-edit") body = <HelperApplicationEditScreen application={state.helperApplication ?? { fullName: displayPersonName(state.customerName), email: state.email, phone: state.phone, services: [], areas: [], available: true, verificationConsent: false, status: "pending", submittedAt: new Date().toISOString() }} onBack={goBack} onSave={(application) => { void (async () => { try { await saveHelperApplication(application); setView("application-status"); Alert.alert("Application submitted", "Your application and the three verification images are saved in private Supabase storage. The documents remain quarantined until a malware scan is completed and a reviewer accepts them."); } catch (error) { const message = error instanceof Error ? error.message : "Please check your connection and try again."; Alert.alert(message.includes("Your application is saved") ? "Application saved · upload needs attention" : "Application not submitted", message); } })(); }} />;
  else if (view === "review-compose" && reviewingRequest) body = <CustomerReviewScreen request={reviewingRequest} helper={HELPERS.find((item) => item.id === reviewingRequest.helperId)} existingReview={state.reviews.find((item) => item.requestId === reviewingRequest.id)} liveAccount={Boolean(currentAuthUserId)} onBack={() => setView("request-detail")} onSave={saveReview} />;
  else if (view === "issue-report" && reportingRequest) body = <IssueReportScreen request={reportingRequest} existingCase={state.supportCases.find((item) => item.requestId === reportingRequest.id)} onBack={() => setView("request-detail")} onSave={saveIssueReport} />;
  else if (view === "helper-schedule") body = <HelperScheduleScreen schedule={state.helperAvailabilitySchedule} onBack={goBack} onSave={(schedule) => {
    void (async () => {
      try {
        const saved = await saveHelperAvailabilitySchedule(schedule);
        setState((previous) => ({ ...previous, helperAvailabilitySchedule: saved }));
        setView("you");
        Alert.alert("Working hours saved", "Your saved days and hours will be used when nearby jobs are matched to you.");
      } catch (error) {
        Alert.alert("Couldn't save working hours", error instanceof Error ? error.message : "Please try again.");
      }
    })();
  }} />;
  else if (view === "payments") body = <PaymentsScreen request={state.requests.find((item) => item.id === selectedRequestId) ?? null} onBack={goBack} onPaid={() => { void (async () => { try { const rows = await getCustomerRequests(); const latest = rows.find((item) => item.id === selectedRequestId); if (latest) patchRequest(latest.id, mapRemoteCustomerRequest(latest)); } catch { /* The next screen refresh will reload the latest payment state. */ } setView("request-detail"); })(); }} onHelp={() => { setReturnTab("payments"); setView("help-centre"); }} />;
  else if (view === "earnings") body = <EarningsScreen showBack={false} onBack={goBack} onHelp={() => { setReturnTab("earnings"); setView("help-centre"); }} />;
  else if (view === "help-centre") body = <HelpCentreScreen mode={state.mode} onBack={goBack} onContact={openSupport} onCall={() => { void callOfficialSupport(); }} />;

  const isTabView = ["home", "requests", "routines", "jobs", "earnings", "you"].includes(view) || (state.mode === "customer" && view === "inbox");
  const tabs: { id: TabId; label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }[] = state.mode === "customer"
    ? [
      { id: "home", label: "Home", icon: "home-outline", activeIcon: "home" },
      { id: "requests", label: "Activity", icon: "calendar-outline", activeIcon: "calendar" },
      { id: "inbox", label: "Messages", icon: "chatbubble-ellipses-outline", activeIcon: "chatbubble-ellipses" },
      { id: "you", label: "Account", icon: "person-outline", activeIcon: "person" }
    ]
    : [
      { id: "home", label: "Home", icon: "home-outline", activeIcon: "home" },
      { id: "jobs", label: "Jobs", icon: "briefcase-outline", activeIcon: "briefcase" },
      { id: "earnings", label: "Earnings", icon: "wallet-outline", activeIcon: "wallet" },
      { id: "you", label: "Account", icon: "person-outline", activeIcon: "person" }
    ];

  if (!loaded) {
    return <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]}><StatusBar barStyle="dark-content" /><View style={styles.loadingStage}><View style={styles.loadingMark}><Ionicons name="home" size={26} color="#FFFFFF" /></View><Text style={styles.loadingTitle}>Neighbourhood Help</Text><Text style={styles.loadingSubtitle}>Getting your space ready…</Text></View></View>;
  }
  if (!state.entryCompleted) {
    return <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]}><StatusBar barStyle="dark-content" /><EntryFlow
      hasApplication={state.helperApplication}
      onCustomerAccess={completeCustomerAccess}
      onExploreDemo={exploreCustomerDemo}
      onOperationsPreview={openOperationsDashboard}
      onHelperDemo={previewApprovedHelperDemo}
      onHelperApplication={saveHelperApplication}
    /></View>;
  }

  if (!isTabView) {
    return <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]}><StatusBar barStyle="dark-content" /><Animated.View style={[styles.screenTransition, { opacity: screenOpacity, transform: [{ translateY: screenTranslate }] }]}>{body}</Animated.View></View>;
  }
  return (
    <View style={[styles.app, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />
      <Animated.View style={[styles.screenTransition, { opacity: screenOpacity, transform: [{ translateY: screenTranslate }] }]}>{body}</Animated.View>
      <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {tabs.map((tab) => {
          const active = view === tab.id;
          return (
            <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => setView(tab.id)} style={({ pressed }) => [styles.tabItem, pressed && styles.pressed]}>
              <View style={[styles.tabActivePill, active && styles.tabActivePillSelected]}>
                <View style={styles.tabIconWrap}><Ionicons name={active ? tab.activeIcon : tab.icon} size={20} color={active ? C.primary : C.subtle} /></View>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
              </View>

            </Pressable>
          );
        })}
      </View>
    </View>
  );
}








const WEEK_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function HelperScheduleScreen({ schedule, onBack, onSave }: {
  schedule: HelperAvailabilitySchedule;
  onBack: () => void;
  onSave: (next: HelperAvailabilitySchedule) => void;
}) {
  const [days, setDays] = useState(schedule.days);
  const [startTime, setStartTime] = useState(schedule.startTime);
  const [endTime, setEndTime] = useState(schedule.endTime);
  const [picker, setPicker] = useState<"start" | "end" | null>(null);
  useEffect(() => {
    setDays(schedule.days);
    setStartTime(schedule.startTime);
    setEndTime(schedule.endTime);
  }, [schedule.days.join(","), schedule.startTime, schedule.endTime]);
  const timeToDate = (value: string) => {
    const [hours, minutes] = value.split(":").map(Number);
    const date = new Date();
    date.setHours(hours || 0, minutes || 0, 0, 0);
    return date;
  };
  const toggleDay = (day: number) => setDays((previous) => previous.includes(day) ? previous.filter((value) => value !== day) : [...previous, day].sort());
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Working hours" onBack={onBack} />
    <ScrollView contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formTitle}>Set your preferred hours.</Text>
      <Text style={styles.formSubtitle}>Choose the days and times you are normally available. You can still go offline at any time.</Text>
      <Text style={styles.inputLabel}>Days you can work</Text>
      <View style={styles.weekDayGrid}>{WEEK_DAYS.map((day, index) => {
        const selected = days.includes(index);
        return <Pressable key={day} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={day} onPress={() => toggleDay(index)} style={[styles.weekDayChip, selected && styles.weekDayChipActive]}><Text style={[styles.weekDayText, selected && styles.weekDayTextActive]}>{day}</Text></Pressable>;
      })}</View>
      <Text style={styles.inputLabel}>Daily hours</Text>
      <View style={styles.dateTimeCard}>
        <Pressable accessibilityRole="button" onPress={() => setPicker("start")} style={styles.dateTimeAction}><Ionicons name="sunny-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.dateTimeLabel}>Start time</Text><Text style={styles.dateTimeValue}>{startTime}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
        <Pressable accessibilityRole="button" onPress={() => setPicker("end")} style={styles.dateTimeAction}><Ionicons name="moon-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.dateTimeLabel}>End time</Text><Text style={styles.dateTimeValue}>{endTime}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
        {picker ? <DateTimePicker value={timeToDate(picker === "start" ? startTime : endTime)} mode="time" display="default" onChange={(event, value) => { const selected = picker; setPicker(null); if (event.type !== "dismissed" && value) { const formatted = value.getHours().toString().padStart(2, "0") + ":" + value.getMinutes().toString().padStart(2, "0"); if (selected === "start") setStartTime(formatted); else setEndTime(formatted); } }} /> : null}
      </View>
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>These are your preferred working hours in the local preview. The preview does not enforce the schedule on a server or guarantee request volume.</Text></View>
      <AppButton label="Save working hours" icon="checkmark" onPress={() => {
        if (!days.length) { Alert.alert("Choose working days", "Select at least one day when you can work."); return; }
        if (startTime >= endTime) { Alert.alert("Check your hours", "The end time must be later than the start time on the same day."); return; }
        onSave({ days, startTime, endTime });
      }} />
    </ScrollView>
  </KeyboardAvoidingView>;
}

function HelpCentreScreen({ mode, onBack, onContact, onCall }: { mode: "customer" | "helper"; onBack: () => void; onContact: () => void; onCall: () => void }) {
  const [expanded, setExpanded] = useState<number | null>(0);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("All topics");
  const customerFaq = [
    { category: "My account", q: "How does a service request work?", a: "Choose a service, add the details, confirm your current location and service address, then review the request. The app matches it with eligible nearby helpers. You and the helper agree on the price before any payment is requested." },
    { category: "Helpers & safety", q: "Can I choose a particular helper?", a: "Neighbourhood Help matches requests automatically. Only helpers who have passed the required review and match the service, area and availability rules can receive eligible offers." },
    { category: "Cancellations", q: "When can I cancel a request?", a: "You can cancel while the request is matching or newly assigned, subject to the status shown in the app. Once the helper has started travelling or work, contact support so the team can review the request." },
    { category: "Helpers & safety", q: "How does completion confirmation work?", a: "The helper marks the work ready. Check that the service is complete, then use the private six-digit completion code in your app. Never share it before the work is finished." },
    { category: "Payments", q: "When do I pay?", a: "You do not pay when you send a request or when a helper accepts it. Payment is requested only after the helper marks the service ready and you confirm completion. A service without a confirmed price will not be charged." },
    { category: "My account", q: "How will I receive updates?", a: "In-app notifications and your notification preferences are supported. SMS and email delivery depend on the relevant provider settings being configured and verified." },
    { category: "My account", q: "How do I update my details or saved address?", a: "Open Account. Choose Personal details to update your profile, or Saved addresses to add, edit, remove or set your default location." },
    { category: "My account", q: "Can I schedule regular help?", a: "Open Activity, choose Routines and start a suggested schedule or create a custom routine. You can edit, pause or resume a saved routine." },
  ];
  const helperFaq = [
    { category: "Helpers & safety", q: "How do I receive requests?", a: "Your account must be approved, identity evidence reviewed, phone verified, available, within capacity and approved for the requested service. Only then can matching offer you eligible jobs." },
    { category: "Helpers & safety", q: "Does submitting an application make me approved?", a: "No. Your application and evidence are submitted for review. You cannot receive real jobs until the required evidence has been scanned, accepted and your application approved." },
    { category: "My account", q: "Can I control when I work?", a: "Use the availability switch to go online or offline. Your approved services, verification state and current job capacity are checked before matching offers are sent." },
    { category: "My account", q: "How do I progress an accepted job?", a: "Use the job actions to mark that you are heading out, start work and mark the work ready for customer confirmation. The customer then checks the service and provides the private completion code." },
    { category: "Payments", q: "When will I receive my earnings?", a: "Payouts are not yet enabled. The payout schedule, platform fee and verified payout-account process must be approved and connected before earnings can be released." },
    { category: "Helpers & safety", q: "Can the customer see my location?", a: "Only when you choose to share it for an active job and the operating system grants foreground location access. Stop sharing from the job screen when you are done." },
  ];
  const faq = mode === "customer" ? customerFaq : helperFaq;
  const topics = [
    { label: "All topics", icon: "grid-outline" as const },
    { label: "Payments", icon: "card-outline" as const },
    { label: "Cancellations", icon: "close-circle-outline" as const },
    { label: "Helpers & safety", icon: "shield-checkmark-outline" as const },
    { label: "My account", icon: "person-circle-outline" as const },
  ];
  const filteredFaq = faq.filter((item) => (topic === "All topics" || item.category === topic)
    && `${item.q} ${item.a}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <View style={styles.flex}>
    <BackHeader title="Help Centre" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.helpHero}><View style={styles.helpHeroIcon}><Ionicons name="help-buoy-outline" size={24} color={C.primary} /></View><Text style={styles.helpHeroTitle}>How can we help?</Text><Text style={styles.helpHeroSub}>Find answers or contact the Neighbourhood Help team.</Text></View>
      <View style={styles.helpSearch}><Ionicons name="search-outline" size={18} color={C.secondary} /><TextInput accessibilityLabel="Search help articles" value={query} onChangeText={(value) => { setQuery(value); setExpanded(null); }} placeholder="Search for help" placeholderTextColor={C.subtle} style={styles.helpSearchInput} />{query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear help search" onPress={() => setQuery("")}><Ionicons name="close-circle" size={17} color={C.subtle} /></Pressable> : null}</View>
      <Text style={styles.helpTopicLabel}>BROWSE BY TOPIC</Text>
      <View style={styles.helpTopicGrid}>{topics.map((item) => <Pressable accessibilityRole="button" accessibilityState={{ selected: topic === item.label }} key={item.label} onPress={() => { setTopic(item.label); setExpanded(null); }} style={[styles.helpTopicCard, topic === item.label && styles.helpTopicCardActive]}><Ionicons name={item.icon} size={18} color={topic === item.label ? "#FFFFFF" : C.primary} /><Text style={[styles.helpTopicText, topic === item.label && styles.helpTopicTextActive]}>{item.label}</Text></Pressable>)}</View>
      <Text style={styles.opsSectionTitle}>Frequently asked questions</Text>
      {filteredFaq.map((item, index) => {
        const isOpen = expanded === index;
        return <View key={item.q} style={styles.faqCard}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={() => setExpanded(isOpen ? null : index)} style={styles.faqQuestion}><View style={{ flex: 1 }}><Text style={styles.faqCategory}>{item.category}</Text><Text style={styles.faqQuestionText}>{item.q}</Text></View><Ionicons name={isOpen ? "chevron-up" : "chevron-down"} size={18} color={C.primary} /></Pressable>
          {isOpen ? <Text style={styles.faqAnswer}>{item.a}</Text> : null}
        </View>;
      })}
      {!filteredFaq.length ? <EmptyState icon="search-outline" title="No answers found" detail="Try another word or choose a different topic." action="Clear search" onAction={() => { setQuery(""); setTopic("All topics"); setExpanded(null); }} /> : null}
      <View style={styles.helpContactCard}><View style={styles.helpContactIcon}><Ionicons name="headset-outline" size={22} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={styles.helpContactTitle}>Still need help?</Text><Text style={styles.helpContactText}>Contact the support team about a request or account issue.</Text></View></View>
      <AppButton label="Call official support" icon="call-outline" variant="secondary" onPress={onCall} />
      <AppButton label="Message support" icon="chatbubble-ellipses-outline" onPress={onContact} />
      <Text style={styles.formFootnote}>Payment is not requested until the service is completed and you confirm it. SMS, Google sign-in and helper payouts require their provider setup.</Text>
    </ScrollView>
  </View>;
}

function PaymentsScreen({ request, onBack, onHelp, onPaid }: { request: ServiceRequest | null; onBack: () => void; onHelp: () => void; onPaid: () => void }) {
  const [quote, setQuote] = useState<PaystackQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteDecisionLoading, setQuoteDecisionLoading] = useState(false);
  const [checkout, setCheckout] = useState<PaystackCheckout | null>(null);
  const [busy, setBusy] = useState<"checkout" | "verify" | null>(null);
  const [notice, setNotice] = useState("");
  const formatAmount = (minor: number, currency: string) => {
    try { return new Intl.NumberFormat("en-NG", { style: "currency", currency }).format(minor / 100); }
    catch { return `${currency.toUpperCase()} ${(minor / 100).toFixed(2)}`; }
  };
  const paymentUnavailableMessage = "Payment is available only after the helper completes the service and you confirm completion.";
  const loadQuote = async () => {
    if (!request || !/^[0-9a-f-]{36}$/i.test(request.id)) return;
    if (request.status !== "completed") {
      setQuote(null);
      setCheckout(null);
      setNotice(paymentUnavailableMessage);
      return;
    }
    setQuoteLoading(true); setNotice("");
    try {
      const result = await getPaystackQuote(request.id);
      setQuote(result);
      if (["refund_pending", "no_payment_required", "not_configured"].includes(result.status)) {
        setCheckout(null);
      } else if (result.intent_id && result.amount_minor != null && result.currency) {
        const resumed: PaystackCheckout = {
          status: result.status === "paid" ? "captured" : result.status === "payment_pending" ? "payment_pending" : result.status === "initializing" ? "initializing" : "ready",
          intent_id: result.intent_id, request_id: result.request_id,
          authorization_url: result.authorization_url ?? undefined,
          amount_minor: result.amount_minor, currency: result.currency, reference: result.reference ?? "",
        };
        setCheckout(resumed);
      } else setCheckout(null);
      if (result.status === "not_configured") setNotice(result.message ?? "A final service total is not available yet. Please contact support for a quote.");
      else if (result.status === "refund_pending") setNotice("We received your payment, but this request could not continue. A refund has been queued for review. Contact support with the receipt reference.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not load your service total. Please refresh.");
    } finally { setQuoteLoading(false); }
  };
  useEffect(() => {
    setQuote(null); setCheckout(null); setNotice("");
    if (request && /^[0-9a-f-]{36}$/i.test(request.id)) void loadQuote();
  }, [request?.id, request?.status]);

  const verifyPayment = async () => {
    if (request?.status !== "completed") { setNotice(paymentUnavailableMessage); return; }
    const intentId = checkout?.intent_id ?? quote?.intent_id ?? undefined;
    if (!intentId || busy) return;
    setBusy("verify"); setNotice("");
    try {
      const result = await verifyPaystackPayment(intentId);
      if (result.status === "captured") {
        setQuote((previous) => previous ? { ...previous, status: "paid", intent_id: result.intent_id ?? intentId,
          amount_minor: result.amount_minor ?? previous.amount_minor, currency: result.currency ?? previous.currency,
          reference: result.reference ?? previous.reference } : previous);
        Alert.alert("Payment confirmed", "Paystack has confirmed payment for your completed service. Thank you.");
        onPaid();
      } else if (result.status === "refund_pending") {
        setQuote((previous) => previous ? { ...previous, status: "refund_pending" } : previous);
        setNotice("Payment received, but the request could not continue. A refund has been queued for review. Please contact support.");
      } else if (result.status === "failed" || result.status === "abandoned") {
        setCheckout(null);
        setNotice("Paystack did not confirm a successful payment. No paid status has been recorded. Refresh the price before trying again.");
        await loadQuote();
      } else {
        setNotice("Paystack has not confirmed the payment yet. Do not pay again. We are checking the same payment reference; refresh its status shortly.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not verify the payment yet. Do not pay again; try checking the same payment status.");
    } finally { setBusy(null); }
  };
  const verifyPaymentRef = useRef(verifyPayment);
  verifyPaymentRef.current = verifyPayment;
  useEffect(() => {
    if (!checkout?.intent_id) return;
    const subscription = NativeAppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void verifyPaymentRef.current();
    });
    return () => subscription.remove();
  }, [checkout?.intent_id]);

  const openSavedCheckout = async () => {
    if (request?.status !== "completed") { setNotice(paymentUnavailableMessage); return; }
    if (!checkout?.authorization_url || busy) return;
    try {
      await Linking.openURL(checkout.authorization_url);
      setNotice("Finish the payment on Paystack. When you return to the app, we will check this same payment reference. Do not start another payment.");
    } catch {
      setNotice("We could not open Paystack on this device. Your checkout is saved; try again or use the payment-status button. You will not be given a new payment reference.");
    }
  };
  const recoverCheckout = async () => {
    if (!request || request.status !== "completed") { setNotice(paymentUnavailableMessage); return; }
    if (!quote?.pricing_id || busy) return;
    setBusy("checkout"); setNotice("");
    try {
      const result = await createPaystackCheckout(request.id, quote.pricing_id);
      setCheckout(result);
      if (result.status === "captured") { setQuote((previous) => previous ? { ...previous, status: "paid" } : previous); onPaid(); return; }
      if (result.authorization_url) {
        await Linking.openURL(result.authorization_url);
        setNotice("We reopened the existing Paystack checkout. It uses the same reference and total. Do not start another payment.");
      } else {
        setNotice("The same checkout is still being checked. Do not pay again. Try refreshing its status in a moment.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not recover the saved checkout yet. Do not start another payment.");
    } finally { setBusy(null); }
  };

  const startCheckout = () => {
    if (!request || request.status !== "completed") { setNotice(paymentUnavailableMessage); return; }
    if (!quote?.pricing_id || quote.amount_minor == null || !quote.currency) {
      setNotice("The exact agreed service total is not ready yet. No payment has been started."); return;
    }
    const amount = formatAmount(quote.amount_minor, quote.currency);
    Alert.alert("Confirm your service total", `${quote.service_name}

Total due now: ${amount}

This is the amount Neighbourhood Help will send to Paystack. Check it before continuing.`, [
      { text: "Review again", style: "cancel" },
      { text: `Pay ${amount}`, onPress: () => { void (async () => {
        setBusy("checkout"); setNotice("");
        try {
          const result = await createPaystackCheckout(request.id, quote.pricing_id!);
          setCheckout(result);
          if (result.status === "captured") { setQuote((previous) => previous ? { ...previous, status: "paid" } : previous); onPaid(); return; }
          if (result.status === "payment_pending" || result.status === "initializing") {
            setNotice("A checkout already exists for this request. We are reusing the same payment reference to prevent duplicate charges. Do not pay again; check its status or resume the saved checkout.");
            if (result.authorization_url) await Linking.openURL(result.authorization_url);
            return;
          }
          if (!result.authorization_url) { setNotice("Paystack is still preparing your secure checkout. Do not tap Pay again; refresh the payment status shortly."); return; }
          await Linking.openURL(result.authorization_url);
          setNotice("Finish the payment on Paystack. When you return, we will check this same payment reference. Do not pay again.");
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "We could not open secure checkout. Your request has not been marked paid. Refresh the status before trying again.");
        } finally { setBusy(null); }
      })(); } },
    ]);
  };


  const decideEstimate = (decision: "approved" | "rejected") => {
    if (request?.status !== "completed") { setNotice(paymentUnavailableMessage); return; }
    const estimate = quote?.quote;
    if (!estimate || quoteDecisionLoading) return;
    const amount = formatAmount(estimate.total_minor, estimate.currency);
    Alert.alert(decision === "approved" ? "Approve this estimate?" : "Decline this estimate?",
      decision === "approved" ? `You are approving ${amount} for this service request. The total will be locked to this request. You will still review and confirm payment separately.` : "The estimate will be declined. No payment will be started.",
      [{ text: "Go back", style: "cancel" }, { text: decision === "approved" ? "Approve estimate" : "Decline estimate", style: decision === "rejected" ? "destructive" : "default", onPress: () => { void (async () => {
        setQuoteDecisionLoading(true); setNotice("");
        try {
          await respondToServiceQuote(estimate.id, decision);
          await loadQuote();
          setNotice(decision === "approved" ? "Estimate approved. Review the locked total and confirm payment separately." : "Estimate declined. No payment has been started. Contact support if you need a revised estimate.");
        } catch (error) { setNotice(error instanceof Error ? error.message : "Your estimate decision could not be saved. Refresh and try again."); }
        finally { setQuoteDecisionLoading(false); }
      })(); } }]);
  };

  const isPaid = quote?.status === "paid" || request?.paymentState === "paid";
  const hasTotal = quote?.amount_minor != null && Boolean(quote.currency);
  return <View style={styles.flex}>
    <BackHeader title="Payments & receipts" onBack={onBack} />
    <ScrollView contentContainerStyle={styles.subPageContent}>
      {request ? <>
        <View style={styles.placeholderHero}>
          <View style={styles.placeholderIcon}><Ionicons name={isPaid ? "checkmark-circle-outline" : "card-outline"} size={25} color={C.primary} /></View>
          <Text style={styles.placeholderTitle}>{isPaid ? "Payment confirmed" : "Review your service total"}</Text>
          <Text style={styles.placeholderSub}>{displayRequestTitle(request)} · {quote?.service_name ?? serviceFor(request.serviceId).name}. You will see the exact amount and currency here before opening Paystack.</Text>
        </View>
        {quoteLoading ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading the approved service total…</Text></View> : null}
        {quote?.status === "quote_pending" && quote.quote ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Review your service estimate</Text>
          <Text style={styles.cardSub}>{quote.quote.scope_description}</Text>
          <DetailRow label="Labour" value={formatAmount(quote.quote.labour_minor, quote.quote.currency)} />
          <DetailRow label="Materials" value={formatAmount(quote.quote.materials_minor, quote.quote.currency)} />
          <DetailRow label="Transport" value={formatAmount(quote.quote.transport_minor, quote.quote.currency)} />
          <DetailRow label="Platform fee" value={formatAmount(quote.quote.platform_fee_minor, quote.quote.currency)} />
          <View style={{ height: 1, backgroundColor: "#EEF0ED", marginVertical: 10 }} />
          <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Total estimate</Text><Text style={styles.priceTotal}>{formatAmount(quote.quote.total_minor, quote.quote.currency)}</Text></View>
          <Text style={styles.formFootnote}>Expires {new Date(quote.quote.expires_at).toLocaleString()}. Approving locks this amount to your request. Payment is a separate step.</Text>
          <AppButton label="Approve estimate" icon="checkmark-circle-outline" loading={quoteDecisionLoading} disabled={quoteDecisionLoading} onPress={() => decideEstimate("approved")} />
          <AppButton label="Decline estimate" icon="close-circle-outline" variant="secondary" disabled={quoteDecisionLoading} onPress={() => decideEstimate("rejected")} />
        </View> : null}
        {hasTotal ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Order summary</Text>
          <DetailRow label="Service" value={quote?.service_name ?? serviceFor(request.serviceId).name} />
          <DetailRow label="Service total" value={formatAmount(quote!.amount_minor!, quote!.currency!)} />
          <View style={{ height: 1, backgroundColor: "#EEF0ED", marginVertical: 10 }} />
          <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Total due now</Text><Text style={styles.priceTotal}>{formatAmount(quote!.amount_minor!, quote!.currency!)}</Text></View>
          <Text style={styles.formFootnote}>This is the approved total locked to this request. Any later change to the catalogue or estimate will not change this checkout.</Text>
        </View> : null}
        {isPaid ? <View style={styles.noticeBox}><Ionicons name="checkmark-circle" size={18} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.noticeText}>Payment confirmed. No further payment is due for this request.</Text>{quote?.reference ? <Text style={styles.smallMuted}>Receipt reference: {quote.reference}</Text> : null}{quote?.paid_at ? <Text style={styles.smallMuted}>Paid {new Date(quote.paid_at).toLocaleString()}</Text> : null}</View></View> : null}
        {quote?.status === "refund_pending" ? <View style={styles.noticeBox}><Ionicons name="alert-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>A refund is awaiting review. Do not make another payment for this request.</Text></View> : null}
        {quote?.status === "not_configured" ? <View style={styles.detailCard}><Text style={styles.sectionTitle}>Price not available yet</Text><Text style={styles.cardSub}>{quote.message ?? "We need to confirm the service total before taking payment."}</Text><AppButton label="Talk to support" variant="secondary" icon="chatbubble-ellipses-outline" onPress={onHelp} /></View> : null}
        {quote?.status === "no_payment_required" ? <Text style={styles.cardSub}>No payment is due for this request.</Text> : null}
        {!isPaid && quote?.status === "ready" && hasTotal ? <>
          <View style={styles.detailCard}><Text style={styles.sectionTitle}>Secure payment</Text><Text style={styles.cardSub}>You will confirm the final agreed amount above before leaving for Paystack. Payment is only available after the service is completed and you confirm it. Neighbourhood Help never asks for your card PIN or OTP in chat or by phone.</Text></View>
          <AppButton label={busy === "checkout" ? "Preparing secure checkout…" : `Pay ${formatAmount(quote!.amount_minor!, quote!.currency!)} with Paystack`} icon="lock-closed-outline" loading={busy === "checkout"} disabled={busy !== null || quoteLoading} onPress={startCheckout} />
        </> : null}
        {!isPaid && checkout?.authorization_url ? <AppButton label="Resume saved Paystack checkout" icon="open-outline" variant="secondary" disabled={busy !== null} onPress={() => { void openSavedCheckout(); }} /> : null}
        {!isPaid && checkout?.status === "initializing" && quote?.pricing_id ? <AppButton label={busy === "checkout" ? "Checking saved checkout…" : "Recover the same checkout"} icon="refresh-outline" variant="secondary" loading={busy === "checkout"} disabled={busy !== null} onPress={() => { void recoverCheckout(); }} /> : null}
        {!isPaid && (checkout?.intent_id || quote?.intent_id) ? <AppButton label={busy === "verify" ? "Checking same payment…" : "Check payment status"} icon="refresh-outline" variant="secondary" loading={busy === "verify"} disabled={busy !== null} onPress={() => { void verifyPayment(); }} /> : null}
        {!isPaid && checkout?.status === "initializing" ? <Text style={styles.formFootnote}>A secure checkout is already being prepared for this request. We reuse the same reference to avoid opening a second payment.</Text> : null}
      </> : <View style={styles.placeholderHero}><View style={styles.placeholderIcon}><Ionicons name="card-outline" size={25} color={C.primary} /></View><Text style={styles.placeholderTitle}>Payments & receipts</Text><Text style={styles.placeholderSub}>Open one of your service requests to view its approved total and payment status.</Text></View>}
      {notice ? <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <AppButton label="Need help with this price? Contact support" variant="secondary" icon="chatbubble-ellipses-outline" onPress={onHelp} />
      <Text style={styles.formFootnote}>A payment is not marked successful because you return from Paystack. The server verifies Paystack's transaction, amount and currency before updating your request. Never pay twice while a status is pending.</Text>
    </ScrollView>
  </View>;
}

function EarningsScreen({ onBack, onHelp, showBack = true }: { onBack: () => void; onHelp: () => void; showBack?: boolean }) {
  return <View style={styles.flex}>
    {showBack ? <BackHeader title="Earnings & payouts" onBack={onBack} /> : null}
    <ScrollView contentContainerStyle={showBack ? styles.subPageContent : styles.scrollContent}>
      {!showBack ? <ScreenHeading title="Earnings" subtitle="Your completed work and payouts will appear here." /> : null}
      <View style={styles.placeholderHero}><View style={styles.placeholderIcon}><Ionicons name="wallet-outline" size={25} color={C.primary} /></View><Text style={styles.placeholderTitle}>Payouts aren't connected yet.</Text><Text style={styles.placeholderSub}>This preview does not calculate earnings, service fees, available balances or payout dates. No income figures are shown because no real transactions exist.</Text></View>
      <Text style={styles.opsSectionTitle}>What will appear here later</Text>
      {["A breakdown of completed and eligible jobs.", "Clear earnings, platform fees and adjustments.", "Verified payout account and payment status.", "Payout history, receipts and support for payment issues."].map((item) => <View key={item} style={styles.futureListRow}><Ionicons name="checkmark-circle-outline" size={17} color={C.primary} /><Text style={styles.futureListText}>{item}</Text></View>)}
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>The demo helper's completed-job count and rating are sample profile data, not an earnings record.</Text></View>
      <AppButton label="Visit Help Centre" variant="secondary" icon="help-circle-outline" onPress={onHelp} />
    </ScrollView>
  </View>;
}

function PrivacyDataScreen({ onBack, onClear, authenticated }: { onBack: () => void; onClear: () => void; authenticated: boolean }) {
  const [requests, setRequests] = useState<RemotePrivacyRequest[]>([]);
  const [loading, setLoading] = useState(authenticated);
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = async () => {
    if (!authenticated) return;
    setLoading(true);
    try { setRequests(await getMyPrivacyRequests()); }
    catch (error) { Alert.alert("Privacy requests unavailable", error instanceof Error ? error.message : "Please try again."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, [authenticated]);
  const exportData = async () => {
    setBusy("export");
    try {
      const result = await requestMyDataExport("Customer requested an account data export.");
      setRequests((previous) => [result.request, ...previous.filter((item) => item.id !== result.request.id)]);
      await Share.share({ title: "Neighbourhood Help data export", message: JSON.stringify(result.export, null, 2) });
    } catch (error) { Alert.alert("Export not ready", error instanceof Error ? error.message : "Please verify your email and try again."); }
    finally { setBusy(null); }
  };
  const requestDeletion = () => Alert.alert("Request account deletion", "This sends a formal deletion request for review. Your account is not deleted immediately; records needed for payments, safety and support may have to be retained by law.", [
    { text: "Cancel", style: "cancel" },
    { text: "Submit request", style: "destructive", onPress: () => { void (async () => {
      setBusy("deletion");
      try {
        const result = await requestMyAccountDeletion("Customer requested account deletion.");
        await refresh();
        Alert.alert("Request recorded", result.message ?? "Your account-deletion request has been recorded for review.");
      } catch (error) { Alert.alert("Request not submitted", error instanceof Error ? error.message : "Please try again."); }
      finally { setBusy(null); }
    })(); } },
  ]);
  const cancelRequest = (request: RemotePrivacyRequest) => Alert.alert("Cancel privacy request?", "This cancels only the pending request. A completed export cannot be recalled.", [
    { text: "Keep request", style: "cancel" },
    { text: "Cancel request", style: "destructive", onPress: () => { void (async () => {
      setBusy(request.id);
      try { await cancelMyPrivacyRequest(request.id); await refresh(); }
      catch (error) { Alert.alert("Could not cancel", error instanceof Error ? error.message : "Please try again."); }
      finally { setBusy(null); }
    })(); } },
  ]);
  return <View style={styles.flex}>
    <BackHeader title="Data & privacy" onBack={onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      {authenticated ? <>
        <View style={styles.privacyIntro}><View style={styles.privacyIcon}><Ionicons name="lock-closed" size={24} color={C.primary} /></View><Text style={styles.privacyTitle}>Your account data is protected.</Text><Text style={styles.privacyDetail}>Your signed-in account is stored securely in Neighbourhood Help services. Access is restricted to your account and authorised service operations.</Text></View>
        <Text style={styles.opsSectionTitle}>Account data</Text>
        {[{ title: "Profile and addresses", detail: "Account contact details and service addresses associated with your requests." }, { title: "Requests and routines", detail: "Service descriptions, scheduling, request status and recurring service preferences." }, { title: "Reviews and support", detail: "Ratings, support cases and messages connected to your account." }, { title: "Helper verification", detail: "If you apply as a helper, verification records are stored privately. Data exports include safe evidence metadata, not identity document images or private storage paths." }, { title: "Preferences and notifications", detail: "Your notification settings and account notifications." }].map((item) => <View key={item.title} style={styles.privacyDataRow}><Text style={styles.privacyRowTitle}>{item.title}</Text><Text style={styles.privacyRowDetail}>{item.detail}</Text></View>)}
        <Text style={styles.opsSectionTitle}>Your privacy controls</Text>
        <AppButton label={busy === "export" ? "Preparing export…" : "Export my account data"} icon="download-outline" onPress={() => { void exportData(); }} disabled={busy !== null} />
        <AppButton label={busy === "deletion" ? "Submitting request…" : "Request account deletion"} variant="danger" icon="trash-outline" onPress={requestDeletion} disabled={busy !== null} />
        <Text style={styles.formFootnote}>Exports are returned only to your signed-in account. Passwords, authentication secrets, payment tokens and actual identity document files are never included. Account deletion is reviewed and is not immediate.</Text>
        <Text style={styles.opsSectionTitle}>Your privacy request history</Text>
        {loading ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your privacy requests…</Text></View> : requests.length ? requests.map((item) => <View key={item.id} style={styles.privacyDataRow}><Text style={styles.privacyRowTitle}>{item.request_type === "data_export" ? "Data export" : "Account deletion"}</Text><Text style={styles.privacyRowDetail}>{item.status.replaceAll("_", " ")} · {new Date(item.requested_at).toLocaleString()}</Text>{item.status === "requested" ? <AppButton label={busy === item.id ? "Cancelling…" : "Cancel pending request"} variant="quiet" onPress={() => cancelRequest(item)} disabled={busy !== null} /> : null}</View>) : <Text style={styles.privacyRowDetail}>You have not submitted any privacy requests yet.</Text>}
      </> : <>
        <View style={styles.privacyIntro}><View style={styles.privacyIcon}><Ionicons name="lock-closed" size={24} color={C.primary} /></View><Text style={styles.privacyTitle}>Local demo data stays on this device.</Text><Text style={styles.privacyDetail}>You are viewing the demo profile. It is stored locally and has no signed-in online account. When you sign in, account data is handled by the secure backend and these server privacy controls become available.</Text></View>
        <Text style={styles.opsSectionTitle}>What the local preview stores</Text>
        {[{ title: "Profile and addresses", detail: "Demo name, email, phone number, service area and saved addresses." }, { title: "Requests and routines", detail: "Sample service requests and recurring schedules." }, { title: "Reviews and reports", detail: "Local preview ratings, feedback and issue reports." }, { title: "Preferences and messages", detail: "Notification switches and demo inbox conversations." }].map((item) => <View key={item.title} style={styles.privacyDataRow}><Text style={styles.privacyRowTitle}>{item.title}</Text><Text style={styles.privacyRowDetail}>{item.detail}</Text></View>)}
        <AppButton label="Reset to sample data" variant="danger" icon="refresh-outline" onPress={onClear} />
        <Text style={styles.formFootnote}>This resets only the local demo on this phone. It is not a production account-deletion action.</Text>
      </>}
    </ScrollView>
  </View>;
}

function OperationsPreviewScreen({ section, onSectionChange, requests, application, supportCases, onBack }: {
  section: "overview" | "requests" | "helpers" | "issues";
  onSectionChange: (next: "overview" | "requests" | "helpers" | "issues") => void;
  requests: ServiceRequest[];
  application: HelperApplicationDraft | null;
  supportCases: SupportCase[];
  onBack: () => void;
}) {
  const activeCount = requests.filter((item) => !["completed", "cancelled"].includes(item.status)).length;
  const completedCount = requests.filter((item) => item.status === "completed").length;
  const items: { id: typeof section; label: string }[] = [
    { id: "overview", label: "Overview" }, { id: "requests", label: "Requests" },
    { id: "helpers", label: "Helpers" }, { id: "issues", label: "Issues" },
  ];
  return <View style={styles.flex}>
    <BackHeader title="Operations preview" onBack={onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.opsPreviewBanner}><View style={styles.opsPreviewTag}><Ionicons name="eye-outline" size={13} color="#FFFFFF" /><Text style={styles.opsPreviewTagText}>READ-ONLY CONCEPT</Text></View><Text style={styles.opsPreviewTitle}>Neighbourhood operations</Text><Text style={styles.opsPreviewSub}>A preview of the team workspace for reviewing requests, helper applications and reported issues.</Text></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.opsSectionTabs}>{items.map((item) => <Pressable accessibilityRole="button" key={item.id} onPress={() => onSectionChange(item.id)} style={[styles.opsSectionTab, section === item.id && styles.opsSectionTabActive]}><Text style={[styles.opsSectionTabText, section === item.id && styles.opsSectionTabTextActive]}>{item.label}</Text></Pressable>)}</ScrollView>
      {section === "overview" ? <>
        <Text style={styles.opsSectionTitle}>Today's overview</Text>
        <View style={styles.opsMetricGrid}>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{requests.length}</Text><Text style={styles.opsMetricLabel}>Total requests</Text></View>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{activeCount}</Text><Text style={styles.opsMetricLabel}>Active requests</Text></View>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{completedCount}</Text><Text style={styles.opsMetricLabel}>Completed</Text></View>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{supportCases.length}</Text><Text style={styles.opsMetricLabel}>Issue reports</Text></View>
        </View>
        <View style={styles.opsSectionCard}><Text style={styles.opsCardTitle}>Helper verification queue</Text><Text style={styles.opsCardValue}>{application ? "1 application waiting" : "No local application submitted"}</Text><Text style={styles.opsCardDetail}>{application ? "A pending application exists in this device preview. No identity checks have been performed." : "Submitted applications will be visible here in a connected operations system."}</Text><View style={styles.opsPendingPill}><View style={styles.opsPendingDot} /><Text style={styles.opsPendingText}>Approval is not available in this preview</Text></View></View>
        <View style={styles.opsSectionCard}><Text style={styles.opsCardTitle}>Operational safeguards</Text>{["Only approved and photo-checked helpers can receive real requests.", "The server must enforce eligibility and first-valid-acceptance rules.", "Completion codes stay private to customers.", "Support cases and safety escalations require a monitored team workflow."].map((item) => <View key={item} style={styles.opsRuleRow}><Ionicons name="shield-checkmark-outline" size={16} color={C.primary} /><Text style={styles.opsRuleText}>{item}</Text></View>)}</View>
      </> : null}
      {section === "requests" ? <><Text style={styles.opsSectionTitle}>Service requests</Text>{requests.length ? requests.map((request) => <View key={request.id} style={styles.opsListCard}><View style={{ flex: 1 }}><Text style={styles.opsCardTitle}>{displayRequestTitle(request)}</Text><Text style={styles.opsCardDetail}>{request.id} · {request.area}</Text><Text style={styles.opsCardDetail}>{request.address}</Text></View><StatusPill status={request.status} /></View>) : <EmptyState icon="file-tray-outline" title="No requests yet" detail="Requests will appear here when the service is connected." />}</> : null}
      {section === "helpers" ? <><Text style={styles.opsSectionTitle}>Helper applications</Text>{application ? <View style={styles.opsListCard}><View style={{ flex: 1 }}><Text style={styles.opsCardTitle}>Pending helper application</Text><Text style={styles.opsCardDetail}>Local application · {application.services.length} services · {application.areas.length} areas</Text><Text style={styles.opsCardDetail}>Submitted {new Date(application.submittedAt).toLocaleDateString()}</Text></View><View style={styles.opsPendingPill}><Text style={styles.opsPendingText}>PENDING</Text></View></View> : <EmptyState icon="people-outline" title="No applications in preview" detail="A real operations queue needs authenticated reviewers and secure document access." />}</> : null}
      {section === "issues" ? <><Text style={styles.opsSectionTitle}>Reported issues</Text>{supportCases.length ? supportCases.map((item) => <View key={item.id} style={styles.opsListCard}><View style={{ flex: 1 }}><Text style={styles.opsCardTitle}>{item.category}</Text><Text style={styles.opsCardDetail}>{item.requestId} · {item.status.toUpperCase()}</Text><Text style={styles.opsCardDetail}>{item.description}</Text></View><Ionicons name="flag-outline" size={18} color={C.primary} /></View>) : <EmptyState icon="checkmark-circle-outline" title="No reports in this preview" detail="Request-linked reports will appear here when submitted on this device." />}</> : null}
      <View style={styles.opsDisclaimer}><Ionicons name="lock-closed-outline" size={17} color={C.amber} /><Text style={styles.opsDisclaimerText}>This is a read-only screen design. It has no admin authentication, no document access, no approve/reject controls and no live operations data. Production access must be role-protected on the server and audited.</Text></View>
    </ScrollView>
  </View>;
}

function HelperApplicationEditScreen({ application, onBack, onSave }: {
  application: HelperApplicationDraft;
  onBack: () => void;
  onSave: (next: HelperApplicationDraft) => void;
}) {
  const [fullName, setFullName] = useState(application.fullName);
  const [email, setEmail] = useState(application.email);
  const [phone, setPhone] = useState(application.phone);
  const [services, setServices] = useState(application.services);
  const [areas, setAreas] = useState(application.areas);
  const [available, setAvailable] = useState(application.available);
  const [consent, setConsent] = useState(application.verificationConsent);
  const [profilePhotoUri, setProfilePhotoUri] = useState(application.profilePhotoUri);
  const [identityDocumentFrontUri, setIdentityDocumentFrontUri] = useState(application.identityDocumentFrontUri);
  const [identityDocumentBackUri, setIdentityDocumentBackUri] = useState(application.identityDocumentBackUri);
  const [pendingEvidence, setPendingEvidence] = useState<Record<string, boolean>>({});
  const evidenceStatus = application.evidenceStatus ?? [];
  const applicationDetailsLocked = ["submitted", "under_review"].includes(application.remoteStatus ?? "");
  const pickEvidenceImage = async (kind: "profile_photo" | "identity_front" | "identity_back", setter: (uri: string) => void) => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { Alert.alert("Photo access needed", "Allow photo-library access to choose your verification image."); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: false, quality: 0.85 });
      if (!result.canceled && result.assets?.[0]?.uri) { setter(result.assets[0].uri); setPendingEvidence((previous) => ({ ...previous, [kind]: true })); }
    } catch { Alert.alert("Couldn't open images", "Check your device permissions and try again."); }
  };
  const evidenceText = (kind: "profile_photo" | "identity_front" | "identity_back", localUri?: string) => {
    const item = evidenceStatus.find((evidence) => evidence.kind === kind);
    if (pendingEvidence[kind]) return "New image selected · not uploaded yet";
    if (item?.scan_state === "rejected" || item?.review_state === "rejected") return "Rejected · choose a replacement";
    if (item?.scan_state === "clean" && item.review_state === "accepted") return "Security scan cleared · accepted by reviewer";
    if (item?.scan_state === "clean") return "Security scan cleared · awaiting reviewer";
    if (item) return "Uploaded privately · quarantined for malware scanning";
    return localUri ? "Selected on this device · not uploaded yet" : "Required · not uploaded";
  };
  const canChooseEvidence = (kind: "profile_photo" | "identity_front" | "identity_back") => {
    const status = application.remoteStatus ?? "";
    if (["approved", "rejected", "closed"].includes(status)) return false;
    if (["submitted", "under_review"].includes(status)) {
      const item = evidenceStatus.find((evidence) => evidence.kind === kind);
      return !item || item.scan_state === "rejected" || item.review_state === "rejected";
    }
    return true;
  };
  const toggle = (values: string[], value: string, setter: (items: string[]) => void) => {
    setter(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Edit helper application" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formTitle}>Your helper application.</Text>
      <Text style={styles.formSubtitle}>Choose the services you can provide and the neighbourhoods you can cover. Your application is submitted to the secure review queue after server validation.</Text>
      {applicationDetailsLocked ? <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>Your details are locked while the review team checks your application. You can still upload an item that is missing or was rejected.</Text></View> : null}
      <Text style={styles.inputLabel}>Full name</Text>
      <TextInput accessibilityLabel="Full name" value={fullName} editable={!applicationDetailsLocked} onChangeText={setFullName} autoCapitalize="words" style={styles.textInput} placeholder="Your full name" placeholderTextColor={C.subtle} />
      <Text style={styles.inputLabel}>Email address</Text>
      <TextInput accessibilityLabel="Email address" value={email} editable={!applicationDetailsLocked} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={styles.textInput} placeholder="you@example.com" placeholderTextColor={C.subtle} />
      <Text style={styles.inputLabel}>Phone number</Text>
      <TextInput accessibilityLabel="Phone number" value={phone} editable={!applicationDetailsLocked} onChangeText={setPhone} keyboardType="phone-pad" style={styles.textInput} placeholder="+234..." placeholderTextColor={C.subtle} />
      <Text style={styles.inputLabel}>Services you can provide</Text>
      <View style={styles.helperChoiceList}>{SERVICES.map((service) => {
        const selected = services.includes(service.id);
        return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: applicationDetailsLocked }} accessibilityLabel={service.name} key={service.id} disabled={applicationDetailsLocked} onPress={() => toggle(services, service.id, setServices)} style={[styles.helperChoice, selected && styles.helperChoiceActive]}>
          <ServiceIcon service={service} size={18} /><Text style={[styles.helperChoiceText, selected && styles.helperChoiceTextActive]}>{service.name}</Text>
          <Ionicons name={selected ? "checkbox" : "square-outline"} size={19} color={selected ? C.primary : C.subtle} />
        </Pressable>;
      })}</View>
      <Text style={styles.inputLabel}>Neighbourhoods you can cover</Text>
      <View style={styles.helperAreaGrid}>{SERVICE_AREAS.map((area) => {
        const selected = areas.includes(area);
        return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: applicationDetailsLocked }} accessibilityLabel={area} key={area} disabled={applicationDetailsLocked} onPress={() => toggle(areas, area, setAreas)} style={[styles.helperAreaChip, selected && styles.helperAreaChipActive]}>
          <Text style={[styles.helperAreaText, selected && styles.helperAreaTextActive]}>{area}</Text>
          {selected ? <Ionicons name="checkmark-circle" size={15} color={C.primary} /> : null}
        </Pressable>;
      })}</View>
      <Text style={styles.inputLabel}>Verification documents</Text>
      <Text style={styles.formSubtitle}>Choose clear images of all three items. They upload to a private bucket and remain quarantined until security scanning and manual review are complete.</Text>
      <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.surface, padding: 12, marginBottom: 15, gap: 10 }}>
        {[
          { key: "profile_photo" as const, title: "Profile photo", local: profilePhotoUri, setter: setProfilePhotoUri },
          { key: "identity_front" as const, title: "Identity document · Front", local: identityDocumentFrontUri, setter: setIdentityDocumentFrontUri },
          { key: "identity_back" as const, title: "Identity document · Back", local: identityDocumentBackUri, setter: setIdentityDocumentBackUri },
        ].map((document) => (
          <View key={document.key} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{document.title}</Text>
              <Text style={styles.rowSub}>{evidenceText(document.key, document.local)}</Text>
            </View>
            <AppButton label={!canChooseEvidence(document.key) ? "Locked" : document.local ? "Change" : evidenceStatus.some((item) => item.kind === document.key && item.scan_state !== "rejected" && item.review_state !== "rejected") ? "Uploaded" : "Choose image"} disabled={!canChooseEvidence(document.key)} onPress={() => { void pickEvidenceImage(document.key, (uri) => document.setter(uri)); }} compact variant="secondary" />
          </View>
        ))}
      </View>
      <View style={styles.helperApplicationAvailabilityCard}><View style={{ flex: 1 }}><Text style={styles.helperApplicationValueTitle}>Available for work</Text><Text style={styles.helperApplicationValueDetail}>This is your stated preference, not an approval status.</Text></View><Switch accessibilityLabel="Available for work" value={available} disabled={applicationDetailsLocked} onValueChange={setAvailable} trackColor={{ false: "#D6DDD7", true: "#A6CDB8" }} thumbColor={available ? C.primary : "#FFFFFF"} /></View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent, disabled: applicationDetailsLocked }} disabled={applicationDetailsLocked} onPress={() => setConsent(!consent)} style={styles.helperApplicationConsentRow}><Ionicons name={consent ? "checkbox" : "square-outline"} size={22} color={consent ? C.primary : C.subtle} /><Text style={styles.helperApplicationConsentText}>I understand that identity, profile-photo and service checks are required before receiving real customer requests.</Text></Pressable>
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>Identity images are sent directly to private Supabase storage using a short-lived upload permission. File type and checksum are verified by the server. All new files remain quarantined until a malware scanner clears them; reviewers cannot approve an application before the required evidence is clean and accepted.</Text></View>
      <AppButton label={applicationDetailsLocked ? "Upload missing evidence" : application.remoteStatus === "more_information_required" ? "Resubmit application" : "Submit helper application"} icon="checkmark" onPress={() => {
        if (!fullName.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || phone.trim().length < 7) { Alert.alert("Check your contact details", "Add your name, a valid email address and a phone number."); return; }
        if (!services.length || !areas.length) { Alert.alert("Choose your coverage", "Select at least one service and one neighbourhood."); return; }
        if (!consent) { Alert.alert("Verification consent needed", "Confirm that you understand the required checks."); return; }
        onSave({ ...application, fullName: fullName.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), services, areas, available, verificationConsent: true, profilePhotoUri, identityDocumentFrontUri, identityDocumentBackUri, status: "pending", submittedAt: new Date().toISOString() });
      }} />
      <Text style={styles.formFootnote}>Your application is saved after the server confirms submission. Identity checks and helper approval are separate review steps.</Text>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function NotificationPreferenceRow({ title, detail, value, onChange }: { title: string; detail: string; value: boolean; onChange: (next: boolean) => void }) {
  return <View style={styles.preferenceRow}><View style={{ flex: 1 }}><Text style={styles.preferenceTitle}>{title}</Text><Text style={styles.preferenceDetail}>{detail}</Text></View><Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ false: "#D8DED9", true: "#9DCBB0" }} thumbColor={value ? C.primary : "#FFFFFF"} /></View>;
}

function NotificationPreferencesScreen({ preferences, onBack, onChange }: { preferences: NotificationPreferences; onBack: () => void; onChange: (next: NotificationPreferences) => void }) {
  const update = (key: keyof NotificationPreferences, value: boolean) => onChange({ ...preferences, [key]: value });
  return <View style={styles.flex}>
    <BackHeader title="Notification preferences" onBack={onBack} />
    <ScrollView contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formTitle}>Choose what reaches you.</Text>
      <Text style={styles.formSubtitle}>Keep the updates that matter and switch off the ones you don't need.</Text>
      <View style={styles.preferenceGroup}>
        <NotificationPreferenceRow title="Request updates" detail="When a helper is assigned, travelling, working or ready for confirmation." value={preferences.requestUpdates} onChange={(value) => update("requestUpdates", value)} />
        <NotificationPreferenceRow title="Routine reminders" detail="A reminder before a recurring service is due." value={preferences.routineReminders} onChange={(value) => update("routineReminders", value)} />
        <NotificationPreferenceRow title="Community news" detail="Optional product updates and neighbourhood announcements." value={preferences.communityNews} onChange={(value) => update("communityNews", value)} />
      </View>
      <Text style={styles.opsSectionTitle}>SMS messages</Text>
      <View style={styles.preferenceGroup}>
        <NotificationPreferenceRow title="Service updates by SMS" detail="Text messages about your request status and helper updates." value={preferences.smsRequestUpdates} onChange={(value) => update("smsRequestUpdates", value)} />
        <NotificationPreferenceRow title="Routine reminders by SMS" detail="Text reminders for recurring services. Only sent to a verified phone number." value={preferences.smsRoutineReminders} onChange={(value) => update("smsRoutineReminders", value)} />
      </View>
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>SMS consent is saved to your account. Messages are sent only when you opt in and your phone number is verified. SMS delivery is not active until the Twilio connection is fixed.</Text></View>
      <Text style={styles.formFootnote}>You can return here and change these settings at any time.</Text>
    </ScrollView>
  </View>;
}



function HelperProfileEditScreen({ helper, onBack, onSave }: {
  helper: Helper;
  onBack: () => void;
  onSave: (profile: Pick<Helper, "name" | "initials" | "specialty" | "services" | "areas">) => void;
}) {
  const [name, setName] = useState(helper.name);
  const [specialty, setSpecialty] = useState(helper.specialty);
  const [services, setServices] = useState(helper.services);
  const [areas, setAreas] = useState(helper.areas);
  const toggle = (values: string[], value: string, setValues: (items: string[]) => void) => {
    setValues(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Edit work profile" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formTitle}>Keep your work profile up to date.</Text>
      <Text style={styles.formSubtitle}>Customers see an accurate description when you're assigned. Changes here are stored only in this device preview.</Text>
      <Text style={styles.inputLabel}>Full name</Text>
      <TextInput accessibilityLabel="Helper full name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="Your full name" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Text style={styles.inputLabel}>What best describes your work?</Text>
      <TextInput accessibilityLabel="Work description" value={specialty} onChangeText={setSpecialty} placeholder="e.g. Home and errands helper" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Text style={styles.inputLabel}>Services you provide</Text>
      <View style={styles.helperChoiceList}>{SERVICES.map((service) => {
        const selected = services.includes(service.id);
        return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={service.name} key={service.id} onPress={() => toggle(services, service.id, setServices)} style={[styles.helperChoice, selected && styles.helperChoiceActive]}>
          <ServiceIcon service={service} size={18} /><Text style={[styles.helperChoiceText, selected && styles.helperChoiceTextActive]}>{service.name}</Text>
          <Ionicons name={selected ? "checkbox" : "square-outline"} size={19} color={selected ? C.primary : C.subtle} />
        </Pressable>;
      })}</View>
      <Text style={styles.inputLabel}>Neighbourhoods you cover</Text>
      <View style={styles.helperAreaGrid}>{SERVICE_AREAS.map((area) => {
        const selected = areas.includes(area);
        return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={area} key={area} onPress={() => toggle(areas, area, setAreas)} style={[styles.helperAreaChip, selected && styles.helperAreaChipActive]}>
          <Text style={[styles.helperAreaText, selected && styles.helperAreaTextActive]}>{area}</Text>
          {selected ? <Ionicons name="checkmark-circle" size={15} color={C.primary} /> : null}
        </Pressable>;
      })}</View>
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>In production, changes to skills and coverage may need approval before they affect request matching. This preview updates local helper eligibility immediately.</Text></View>
      <AppButton label="Save work profile" icon="checkmark" onPress={() => {
        if (!name.trim() || !specialty.trim()) { Alert.alert("Complete your profile", "Add your name and a short work description."); return; }
        if (!services.length || !areas.length) { Alert.alert("Choose your coverage", "Select at least one service and one neighbourhood."); return; }
        const initials = name.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase();
        onSave({ name: name.trim(), initials, specialty: specialty.trim(), services, areas });
      }} />
      <Text style={styles.formFootnote}>Approval status, photo-check status, rating and completed-job totals are not editable here.</Text>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function SafetyTip(props: { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string }) {
  return <View style={styles.safetyTip}>
    <View style={styles.safetyTipIcon}><Ionicons name={props.icon} size={20} color={C.primary} /></View>
    <View style={{ flex: 1 }}><Text style={styles.safetyTipTitle}>{props.title}</Text><Text style={styles.safetyTipDetail}>{props.detail}</Text></View>
  </View>;
}

function TrustSafetyScreen({ onBack, onContactSupport, onCallSupport }: { onBack: () => void; onContactSupport: () => void; onCallSupport: () => void }) {
  return <View style={styles.flex}>
    <BackHeader title="Trust and safety" onBack={onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.safetyIntro}>
        <View style={styles.safetyIntroIcon}><Ionicons name="shield-checkmark" size={27} color="#FFFFFF" /></View>
        <Text style={styles.safetyIntroTitle}>Your safety comes first.</Text>
        <Text style={styles.safetyIntroDetail}>A few simple rules help protect customers and helpers when arranging services close to home.</Text>
      </View>
      <SafetyTip icon="person-circle-outline" title="Use approved helpers" detail="Before real customer requests can be assigned, a helper must pass identity, profile-photo and service checks. An application or uploaded image alone is not approval." />
      <SafetyTip icon="clipboard-outline" title="Keep requests inside the app" detail="Use the request details and support flow to keep instructions and updates connected to the service. Do not rely on an unrecorded change to the job." />
      <SafetyTip icon="key-outline" title="Protect your completion code" detail="The code belongs to the customer. Share it only after the work is finished and you have checked it. A helper should never ask for it before starting or while work is still in progress." />
      <SafetyTip icon="location-outline" title="You control location sharing" detail="Location permission is requested when an active job needs it. Sharing is controlled from the job screen and should be stopped when it is no longer needed." />
      <SafetyTip icon="lock-closed-outline" title="Keep private information private" detail="Never share your password, sign-in code or private completion code. Identity evidence is uploaded through the private verification flow; a submitted document is not the same as an approved helper account." />
      <View style={styles.safetyWarning}><Ionicons name="alert-circle-outline" size={19} color={C.amber} /><Text style={styles.safetyWarningText}>Some provider connections, including SMS, email, document scanning and payouts, still require production configuration. For immediate danger, contact local emergency services first.</Text></View>
      <AppButton label="Call official support" icon="call-outline" variant="secondary" onPress={onCallSupport} />
      <AppButton label="Message support" icon="chatbubble-ellipses-outline" variant="secondary" onPress={onContactSupport} />
      <Text style={styles.formFootnote}>These are product guidelines for the preview, not a substitute for local emergency or professional assistance.</Text>
    </ScrollView>
  </View>;
}

function RoutineCard({ routine, onToggle, onEdit, onDelete }: { routine: Routine; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  return (
    <View style={styles.requestCard}>
      <View style={styles.requestCardTop}><ServiceIcon service={serviceFor(routine.serviceId)} size={21} /><View style={[styles.statusPill, { backgroundColor: routine.active ? "#E8F3EC" : C.surfaceMuted }]}><Text style={[styles.statusText, { color: routine.active ? C.primary : C.secondary }]}>{routine.active ? "Active" : "Paused"}</Text></View></View>
      <Text style={styles.cardTitle}>{routine.title}</Text><Text style={styles.cardSub}>{routine.address}</Text>
      <View style={styles.cardFooter}><View><Text style={styles.smallMuted}>{routine.frequency}</Text><Text style={styles.rowSub}>{routine.active ? "Next: " + routine.nextDate : "Paused · next: " + routine.nextDate}</Text></View><View style={styles.routineActions}><Pressable accessibilityRole="button" onPress={onEdit} style={styles.routineEdit}><Ionicons name="create-outline" size={14} color={C.primary} /><Text style={styles.routineEditText}>Edit</Text></Pressable><AppButton label={routine.active ? "Pause" : "Resume"} variant="secondary" compact onPress={onToggle} /><Pressable accessibilityRole="button" accessibilityLabel="Delete routine" onPress={onDelete} style={styles.routineDelete}><Ionicons name="trash-outline" size={17} color={C.danger} /></Pressable></View></View>
    </View>
  );
}
function MenuRow(props: { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={props.onPress} style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}><View style={styles.menuIcon}><Ionicons name={props.icon} size={20} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{props.title}</Text><Text style={styles.rowSub}>{props.detail}</Text></View><Ionicons name="chevron-forward" size={17} color={C.subtle} /></Pressable>;
}
function HelperRequestCard({ request, onPress }: { request: ServiceRequest; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.requestCard, pressed && styles.pressed]}><View style={styles.requestCardTop}><ServiceIcon service={serviceFor(request.serviceId)} size={21} /><StatusPill status={request.status} /></View><Text style={styles.cardTitle}>{displayRequestTitle(request)}</Text><Text style={styles.cardSub}>{request.address}</Text><Text style={styles.smallMuted}>{request.preferredWindow}</Text><View style={styles.cardFooter}><Text style={styles.smallMuted}>{request.id}</Text><Text style={styles.linkText}>{request.status === "matching" ? "Review request" : "View job"} <Ionicons name="arrow-forward" size={12} /></Text></View></Pressable>;
}
function SupportComposer({ onSend, initialMessage = "", onMessageConsumed }: { onSend: (text: string) => void; initialMessage?: string; onMessageConsumed?: () => void }) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const sendLock = useRef(false);
  useEffect(() => {
    if (initialMessage) { setMessage(initialMessage); sendLock.current = false; setSending(false); onMessageConsumed?.(); }
  }, [initialMessage]);
  const updateMessage = (value: string) => {
    setMessage(value);
    if (value.trim()) {
      sendLock.current = false;
      setSending(false);
    }
  };
  const sendMessage = () => {
    const value = message.trim();
    if (!value || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    onSend(value);
    setMessage("");
  };
  return <View style={styles.composerRow}><TextInput accessibilityLabel="Write a support message" value={message} onChangeText={updateMessage} placeholder="Write a message..." placeholderTextColor={C.subtle} style={styles.composerInput} multiline /><Pressable accessibilityRole="button" accessibilityLabel="Send support message" accessibilityState={{ disabled: !message.trim() || sending }} disabled={!message.trim() || sending} onPress={sendMessage} style={[styles.sendButton, (!message.trim() || sending) && styles.buttonDisabled]}><Ionicons name="arrow-up" size={19} color="#FFFFFF" /></Pressable></View>;
}

function ComposeScreen(props: { initialServiceId: string | null; addresses: string[]; area: string; liveAccount?: boolean; onBack: () => void; onCreate: (input: { serviceId: string; description: string; area: string; address: string; preferredWindow: string; scheduledAt?: string; budgetMinor: number; location: GeoPoint }) => void | Promise<void> }) {
  const serviceId = props.initialServiceId ?? SERVICES[0].id;
  const selectedService = serviceFor(serviceId);
  const quoteFirst = QUOTE_FIRST_SERVICE_IDS.has(serviceId);
  const basePriceGuide = SERVICE_PRICE_GUIDES[serviceId];
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [description, setDescription] = useState("");
  const [budgetInput, setBudgetInput] = useState("");
  const [address, setAddress] = useState(props.addresses[0] ?? "");
  const [gateNote, setGateNote] = useState("");
  const [pickupWindow, setPickupWindow] = useState("2–4 PM");
  const [scheduleMode, setScheduleMode] = useState<"asap" | "today-5pm" | "scheduled">("asap");
  const [scheduledDate, setScheduledDate] = useState(() => { const value = new Date(); value.setHours(value.getHours() + 1, 0, 0, 0); return value; });
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(serviceId === "water" ? 2 : serviceId === "waste" ? 4 : 1);
  const [emptyCylinderSwap, setEmptyCylinderSwap] = useState(false);
  const [gasAccess, setGasAccess] = useState("Ground floor");
  const [waterType, setWaterType] = useState("Drinking water");
  const [waterContainer, setWaterContainer] = useState("Dispenser bottle · 19 L");
  const [waterAccess, setWaterAccess] = useState("Ground floor");
  const [laundryService, setLaundryService] = useState("Wash & fold");
  const [laundryBagSize, setLaundryBagSize] = useState("Medium");
  const [laundryAddOns, setLaundryAddOns] = useState<string[]>([]);
  const [laundryReturn, setLaundryReturn] = useState("24 hours");
  const [cleaningPlaceType, setCleaningPlaceType] = useState("Flat");
  const [cleaningBedrooms, setCleaningBedrooms] = useState(2);
  const [cleaningBathrooms, setCleaningBathrooms] = useState(1);
  const [cleaningType, setCleaningType] = useState("Standard");
  const [cleaningExtras, setCleaningExtras] = useState<string[]>(["Windows"]);
  const [cleaningSupplies, setCleaningSupplies] = useState(false);
  const [cleaningWeekly, setCleaningWeekly] = useState(false);
  const [wasteType, setWasteType] = useState("Household bags");
  const [wasteReason, setWasteReason] = useState("Regular rubbish");
  const [wasteBagSize, setWasteBagSize] = useState("Standard");
  const [wasteCollectionPoint, setWasteCollectionPoint] = useState("At the gate");
  const [wasteWeekly, setWasteWeekly] = useState(false);
  const [wastePhotoUri, setWastePhotoUri] = useState<string | null>(null);
  const [marketItems, setMarketItems] = useState<Array<{ name: string; quantity: string }>>([]);
  const [marketItemName, setMarketItemName] = useState("");
  const [marketItemQuantity, setMarketItemQuantity] = useState("1");
  const [marketSpendingCap, setMarketSpendingCap] = useState("");
  const [marketAllowSubstitutions, setMarketAllowSubstitutions] = useState(true);
  const [marketShopAt, setMarketShopAt] = useState("Nearest market");
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [location, setLocation] = useState<GeoPoint | undefined>();
  const [locationArea, setLocationArea] = useState(props.area || "");
  const [locating, setLocating] = useState(false);
  const [locationPermissionDenied, setLocationPermissionDenied] = useState(false);
  const gasPriceGuides: Record<string, { min: number; max: number; sampleLabel: string }> = {
    "3 kg": { min: 4000, max: 5000, sampleLabel: "3 kg cylinder · sample guide" },
    "6 kg": { min: 8000, max: 9500, sampleLabel: "6 kg cylinder · sample guide" },
    "12.5 kg": { min: 16000, max: 19000, sampleLabel: "12.5 kg cylinder · sample guide" },
    "25 kg": { min: 32000, max: 38000, sampleLabel: "25 kg cylinder · sample guide" },
  };
  const priceGuide = serviceId === "gas" ? gasPriceGuides[selectedOptions[0] ?? "12.5 kg"]
    : serviceId === "water" && (waterType !== "Drinking water" || waterContainer !== "Dispenser bottle · 19 L" || quantity !== 2) ? undefined
      : serviceId === "laundry" && laundryBagSize !== "Medium" ? undefined
        : basePriceGuide;

  const quickOptionsByService: Record<string, string[]> = {
    laundry: ["Wash & fold", "Wash & iron", "Iron only", "Pickup & delivery"],
    cleaning: ["Studio", "1 bedroom", "2 bedrooms", "Deep cleaning"],
    gas: ["3 kg", "6 kg", "12.5 kg", "25 kg"],
    water: ["1 dispenser", "2 dispensers", "Bottled water", "Bulk delivery"],
    plumbing: ["Leaking tap", "Blocked sink", "Pipe repair", "New installation"],
    electrical: ["Fault diagnosis", "Lighting", "Socket repair", "Installation"],
    market: ["Groceries", "Fresh vegetables", "Household items", "Pharmacy pickup"],
    waste: ["Household bags", "Bulky waste", "One-time pickup", "Regular collection"],
    parcel: ["Document", "Small parcel", "Fragile item", "Same-day delivery"],
    moving: ["Small items", "Furniture", "Loading help", "Room move"],
  };
  const quickOptions = quickOptionsByService[serviceId] ?? ["One-time service", "Regular service"];
  const toggleQuickOption = (option: string) => setSelectedOptions((previous) => previous.includes(option) ? previous.filter((item) => item !== option) : [...previous, option]);
  const toggleCleaningExtra = (option: string) => setCleaningExtras((previous) => previous.includes(option) ? previous.filter((item) => item !== option) : [...previous, option]);
  const addMarketItem = () => {
    const name = marketItemName.trim();
    const itemQuantity = marketItemQuantity.trim() || "1";
    if (!name) { Alert.alert("Add an item", "Enter the name of the item you want the shopper to buy."); return; }
    setMarketItems((previous) => [...previous, { name, quantity: itemQuantity }]);
    setMarketItemName("");
    setMarketItemQuantity("1");
  };
  const pickWastePhoto = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { Alert.alert("Photo access needed", "Allow photo-library access to choose a reference photo of the bulky items."); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, quality: 0.8 });
      if (!result.canceled && result.assets?.[0]?.uri) setWastePhotoUri(result.assets[0].uri);
    } catch { Alert.alert("Couldn't open images", "Check your device permissions and try again."); }
  };
  const continueFromDetails = () => {
    if (serviceId === "market") {
      const cap = Number(marketSpendingCap.replace(/[\s,]/g, "").trim());
      if (!marketItems.length) { Alert.alert("Add your shopping list", "Add at least one item before continuing."); return; }
      if (!Number.isFinite(cap) || cap <= 0) { Alert.alert("Set a spending cap", "Enter the maximum amount the shopper may spend on the items."); return; }
    }
    setStep(2);
  };
  const todayAtFive = () => { const value = new Date(); value.setHours(17, 0, 0, 0); if (value.getTime() <= Date.now()) value.setDate(value.getDate() + 1); return value; };
  const preferredWindow = scheduleMode === "asap" ? "As soon as available"
    : scheduleMode === "today-5pm" ? (scheduledDate.toDateString() === new Date().toDateString() ? "Today · 5 PM" : "Tomorrow · 5 PM")
      : scheduledDate.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
  const hasDedicatedServiceForm = ["gas", "water", "laundry", "cleaning", "waste", "market"].includes(serviceId);
  const serviceSpecificDetailText = serviceId === "gas"
    ? [`Cylinder size: ${selectedOptions[0] ?? "12.5 kg"}`, `Quantity: ${quantity} cylinder${quantity === 1 ? "" : "s"}`, emptyCylinderSwap ? "Empty cylinder swap requested" : "No empty-cylinder swap", `Delivery access: ${gasAccess}`].join(". ")
    : serviceId === "water"
      ? [`Water type: ${waterType}`, `Container: ${waterContainer}`, `Quantity: ${quantity}`, `Delivery access: ${waterAccess}`].join(". ")
      : serviceId === "laundry"
        ? [`Laundry service: ${laundryService}`, `Bag size: ${laundryBagSize}`, `Add-ons: ${laundryAddOns.length ? laundryAddOns.join(", ") : "None"}`, `Return time: ${laundryReturn}`].join(". ")
        : serviceId === "cleaning"
          ? [`Place type: ${cleaningPlaceType}`, `Bedrooms: ${cleaningBedrooms}`, `Bathrooms: ${cleaningBathrooms}`, `Clean type: ${cleaningType}`, `Extras: ${cleaningExtras.length ? cleaningExtras.join(", ") : "None"}`, cleaningSupplies ? "Helper brings supplies" : "Customer supplies cleaning materials", cleaningWeekly ? "Customer would prefer weekly cleaning" : "One-off cleaning requested"].join(". ")
          : serviceId === "waste"
            ? [`Waste type: ${wasteType}`, `Collection need: ${wasteReason}`, `Bag size: ${wasteBagSize}`, `Number of bags/items: ${quantity}`, `Collection point: ${wasteCollectionPoint}`, wasteWeekly ? "Customer would prefer weekly collection" : "One-time collection requested"].join(". ")
            : serviceId === "market"
              ? [`Shopping list: ${marketItems.map((item) => `${item.name} (${item.quantity})`).join("; ")}`, `Shopping spending cap: ₦${marketSpendingCap || "Not set"}`, `Substitutions: ${marketAllowSubstitutions ? "Allowed; ask customer if unsure" : "Not allowed"}`, `Shop at: ${marketShopAt}`, "Helper service fee is separate from the shopping spending cap"].join(". ")
              : "";
  const selectedDetailText = [
    serviceSpecificDetailText,
    !hasDedicatedServiceForm ? selectedOptions.join(", ") : "",
    !hasDedicatedServiceForm ? `Quantity: ${quantity}` : "",
    description.trim(),
  ].filter(Boolean).join(". ");
  const finalDescription = [
    selectedDetailText || selectedService.description,
    gateNote.trim() ? `Access details: ${gateNote.trim()}` : "",
    `Pickup window: ${pickupWindow}`,
  ].filter(Boolean).join(". ");
  const showQuantity = ["parcel"].includes(serviceId);
  const scheduledAt = scheduleMode === "asap" ? undefined : (scheduleMode === "today-5pm" ? todayAtFive().toISOString() : scheduledDate.toISOString());
  const parsedBudget = Number(budgetInput.replace(/[\s,]/g, "").trim());
  const budgetMinor = Number.isFinite(parsedBudget) && parsedBudget > 0 ? Math.round(parsedBudget * 100) : 0;
  const priceMidpoint = priceGuide ? Math.round(((priceGuide.min + priceGuide.max) / 2) / 500) * 500 : null;
  const quickPriceOptions = priceGuide ? [...new Set([priceGuide.min, priceMidpoint ?? priceGuide.min, priceGuide.max])] : [];
  const enteredOfferNaira = budgetMinor / 100;
  const priceGaugePosition = priceGuide && budgetMinor > 0
    ? Math.max(0, Math.min(100, ((enteredOfferNaira - priceGuide.min) / Math.max(1, priceGuide.max - priceGuide.min)) * 100))
    : 50;

  const submitRequest = async () => {
    // TODO(backend): Add a quote-request contract that does not require customerBudgetMinor.
    if (quoteFirst) {
      Alert.alert("Quote request not available yet", "The current request API requires an opening offer of at least ₦100. The quote-first screen is ready, but the backend needs a quote request path before it can submit without a price. No request has been sent.");
      return;
    }
    if (submitLock.current) return;
    if (budgetMinor < 10000) {
      Alert.alert("Enter your opening offer", "Set an opening offer of at least ₦100. A helper can accept it or suggest another amount.");
      return;
    }
    // TODO(backend): Allow saved-address requests without requiring latitude/longitude.
    if (!location) {
      Alert.alert("Device location required for now", "Your saved address is selected, but the current request service still requires device coordinates to submit. Use the location button for this request.");
      return;
    }
    if (!address.trim() || address.trim().length < 6) {
      Alert.alert("Add your service address", "Include your house, flat, building or a nearby landmark.");
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    try {
      await props.onCreate({ serviceId, description: finalDescription, area: locationArea || props.area || "Current location", address: address.trim(), preferredWindow, scheduledAt, budgetMinor, location });
    } catch (error) {
      submitLock.current = false;
      setSubmitting(false);
      Alert.alert("Request not saved", error instanceof Error ? error.message : "Please check your connection and try again.");
    }
  };

  const useLocation = async () => {
    if (locating) return;
    setLocating(true);
    setLocationPermissionDenied(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setLocation(undefined);
        setLocationPermissionDenied(true);
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point: GeoPoint = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy ?? undefined, updatedAt: new Date().toISOString() };
      setLocation(point);
      try {
        const results = await Location.reverseGeocodeAsync({ latitude: point.latitude, longitude: point.longitude });
        const first = results[0];
        if (first) {
          const neighbourhood = first.district || first.subregion || first.name || first.city || first.region || "Current location";
          const city = first.city || first.region || "";
          const area = city && city.toLowerCase() !== neighbourhood.toLowerCase() ? neighbourhood + ", " + city : neighbourhood;
          const label = [first.name, first.street, first.district, first.city, first.region].filter((value, index, all): value is string => Boolean(value) && all.indexOf(value) === index).join(", ");
          setLocationArea(area);
          // Keep a selected saved address; only use the reverse-geocoded label when no address was chosen.
          if (!address.trim()) setAddress(label || area);
        } else {
          setLocationArea(props.area || "Current location");
          if (!address.trim()) setAddress(props.area || "Current location");
        }
      } catch {
        setLocationArea(props.area || "Current location");
        if (!address.trim()) setAddress(props.area || "Current location");
      }
    } catch {
      setLocation(undefined);
      setLocationPermissionDenied(true);
      Alert.alert("Couldn't find your location", "Turn on Location on your phone and try again.");
    } finally { setLocating(false); }
  };

  const stepTrack = (current: 1 | 2 | 3) => <View style={styles.requestStepTrack}>
    <View style={[styles.requestStepBar, current >= 1 && styles.requestStepDone]} />
    <View style={[styles.requestStepBar, current >= 2 && styles.requestStepDone]} />
    <View style={[styles.requestStepBar, current >= 3 && styles.requestStepDone]} />
  </View>;

  if (step === 2) return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="New request" onBack={() => setStep(1)} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      {stepTrack(2)}
      <Text style={styles.requestStepEyebrow}>STEP 2 OF 3 · WHERE & WHEN</Text>
      <View style={styles.selectedServiceSummary}><ServiceIcon service={selectedService} size={22} /><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{selectedService.name}</Text><Text style={styles.rowSub}>{selectedService.description}</Text></View><Text style={styles.reviewPriceLabel}>{quoteFirst ? "Quote first" : "Offer price"}</Text></View>
      <Text style={styles.formTitle}>Where should the helper come?</Text>
      {props.addresses.length ? <View style={styles.savedAddressPrimary}>
        <View style={styles.savedAddressPrimaryIcon}><Ionicons name="home-outline" size={20} color={C.primary} /></View>
        <View style={{ flex: 1 }}><Text style={styles.savedAddressPrimaryEyebrow}>SAVED ADDRESS · DEFAULT</Text><Text style={styles.savedAddressPrimaryText}>{props.addresses[0]}</Text><Text style={styles.smallMuted}>{props.area || "Your saved location"}</Text></View>
        <Pressable accessibilityRole="button" onPress={() => setAddress(props.addresses[0])} style={styles.savedAddressChange}><Text style={styles.savedAddressChangeText}>Use</Text></Pressable>
      </View> : <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>No saved address yet. Enter the service address below.</Text></View>}
      {props.addresses.length > 1 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedAddressChips}>{props.addresses.map((saved) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: address === saved }} key={saved} onPress={() => setAddress(saved)} style={[styles.savedAddressChip, address === saved && styles.savedAddressChipActive]}><Ionicons name="bookmark-outline" size={13} color={address === saved ? C.primary : C.secondary} /><Text numberOfLines={1} style={[styles.savedAddressText, address === saved && styles.savedAddressTextActive]}>{saved}</Text></Pressable>)}</ScrollView> : null}
      <Text style={styles.inputLabel}>Service address</Text>
      <TextInput accessibilityLabel="Service address" value={address} onChangeText={setAddress} placeholder="House / flat number, street or landmark" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: locating }} disabled={locating} onPress={() => { void useLocation(); }} style={styles.locationAction}><Ionicons name="locate-outline" size={18} color={C.primary} /><Text style={styles.locationActionText}>{locating ? "Finding your location…" : "Use my current location"}</Text><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
      {location ? <View style={styles.noticeBox}><Ionicons name="checkmark-circle" size={18} color={C.primary} /><Text style={styles.noticeText}>Device location confirmed for this request. Your selected service address remains {address ? "unchanged" : "available to edit"}.</Text></View> : <View style={styles.backendDependencyNote}><Ionicons name="information-circle-outline" size={18} color={C.amber} /><Text style={styles.backendDependencyText}>{locationPermissionDenied ? "Location permission was not granted. You can still enter and review your saved address, but the current request API will not submit until device coordinates are available." : "Saved addresses are shown first. The current request API still requires device coordinates to submit, even when you choose a saved address; GPS cannot be optional until that backend requirement is changed."}</Text></View>}
      <Text style={styles.inputLabel}>Gate or flat details <Text style={styles.smallMuted}>(optional)</Text></Text>
      <TextInput accessibilityLabel="Gate or flat details" value={gateNote} onChangeText={setGateNote} placeholder="e.g. Blue gate, ring the bell twice" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Text style={styles.inputLabel}>When do you need it?</Text>
      <View style={styles.windowOptions}>
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: scheduleMode === "asap" }} onPress={() => setScheduleMode("asap")} style={[styles.windowOption, scheduleMode === "asap" && styles.windowOptionActive]}><Text style={[styles.windowOptionText, scheduleMode === "asap" && styles.windowOptionTextActive]}>As soon as possible</Text></Pressable>
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: scheduleMode === "today-5pm" }} onPress={() => { setScheduledDate(todayAtFive()); setScheduleMode("today-5pm"); }} style={[styles.windowOption, scheduleMode === "today-5pm" && styles.windowOptionActive]}><Text style={[styles.windowOptionText, scheduleMode === "today-5pm" && styles.windowOptionTextActive]}>Today · 5 PM</Text></Pressable>
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: scheduleMode === "scheduled" }} onPress={() => setScheduleMode("scheduled")} style={[styles.windowOption, scheduleMode === "scheduled" && styles.windowOptionActive]}><Text style={[styles.windowOptionText, scheduleMode === "scheduled" && styles.windowOptionTextActive]}>Pick time</Text></Pressable>
      </View>
      {scheduleMode !== "asap" ? <View style={styles.dateTimeCard}>
        <Pressable accessibilityRole="button" onPress={() => { setShowTimePicker(false); setShowDatePicker(true); }} style={styles.dateTimeAction}><Ionicons name="calendar-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.dateTimeLabel}>Date</Text><Text style={styles.dateTimeValue}>{scheduledDate.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "long", year: "numeric" })}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
        {scheduleMode === "scheduled" ? <Pressable accessibilityRole="button" onPress={() => { setShowDatePicker(false); setShowTimePicker(true); }} style={styles.dateTimeAction}><Ionicons name="time-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.dateTimeLabel}>Time</Text><Text style={styles.dateTimeValue}>{scheduledDate.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable> : null}
        {showDatePicker ? <DateTimePicker value={scheduledDate} mode="date" minimumDate={new Date()} display="default" onChange={(event, value) => { setShowDatePicker(false); if (event.type !== "dismissed" && value) { const next = new Date(scheduledDate); next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate()); setScheduledDate(next); } }} /> : null}
        {showTimePicker ? <DateTimePicker value={scheduledDate} mode="time" display="default" onChange={(event, value) => { setShowTimePicker(false); if (event.type !== "dismissed" && value) { const next = new Date(scheduledDate); next.setHours(value.getHours(), value.getMinutes(), 0, 0); setScheduledDate(next); } }} /> : null}
      </View> : null}
      <Text style={styles.inputLabel}>Pickup window</Text>
      <View style={styles.windowOptions}>
        {["2–4 PM", "4–6 PM", "Tomorrow AM"].map((window) => <Pressable key={window} accessibilityRole="radio" accessibilityState={{ selected: pickupWindow === window }} onPress={() => setPickupWindow(window)} style={[styles.windowOption, pickupWindow === window && styles.windowOptionActive]}><Text style={[styles.windowOptionText, pickupWindow === window && styles.windowOptionTextActive]}>{window}</Text></Pressable>)}
      </View>
      <AppButton label="Continue" icon="arrow-forward" disabled={!address.trim() || address.trim().length < 6 || locating} onPress={() => setStep(3)} />
    </ScrollView>
  </KeyboardAvoidingView>;

  if (step === 3) return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="New request" onBack={() => setStep(2)} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      {stepTrack(3)}
      <Text style={styles.requestStepEyebrow}>STEP 3 OF 3 · {quoteFirst ? "REQUEST A QUOTE" : "OFFER & SEND"}</Text>
      <View style={styles.selectedServiceSummary}><ServiceIcon service={selectedService} size={22} /><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{selectedService.name}</Text><Text style={styles.rowSub}>{selectedService.description}</Text></View><Text style={styles.reviewPriceLabel}>{quoteFirst ? "Quote first" : "Offer price"}</Text></View>
      {quoteFirst ? <View style={styles.quoteExplainerCard}>
        <Text style={styles.sectionTitle}>How quotes work</Text>
        <View style={styles.quoteExplainerStep}><View style={styles.quoteExplainerNumber}><Text style={styles.quoteExplainerNumberText}>1</Text></View><View style={{ flex: 1 }}><Text style={styles.rowTitle}>Send the details</Text><Text style={styles.rowSub}>Describe the issue and add photos or a short video when available.</Text></View></View>
        <View style={styles.quoteExplainerStep}><View style={styles.quoteExplainerNumber}><Text style={styles.quoteExplainerNumberText}>2</Text></View><View style={{ flex: 1 }}><Text style={styles.rowTitle}>A helper reviews the job</Text><Text style={styles.rowSub}>They may need to inspect the work or ask for more information.</Text></View></View>
        <View style={styles.quoteExplainerStep}><View style={styles.quoteExplainerNumber}><Text style={styles.quoteExplainerNumberText}>3</Text></View><View style={{ flex: 1 }}><Text style={styles.rowTitle}>Agree before work begins</Text><Text style={styles.rowSub}>You review the quote and agree the final price before the job starts.</Text></View></View>
        <Text style={styles.formFootnote}>No payment is due when you ask for a quote.</Text>
      </View> : <View style={styles.detailCard}>
        <Text style={styles.sectionTitle}>Your offer</Text>
        <Text style={styles.cardSub}>Set an opening price. A helper can accept it or suggest another amount.</Text>
        <View style={styles.offerInputRow}><Text style={styles.offerCurrency}>₦</Text><TextInput accessibilityLabel="Your opening offer in naira" value={budgetInput} onChangeText={(value) => setBudgetInput(value.replace(/[^0-9.,]/g, ""))} keyboardType="decimal-pad" placeholder="4,000" placeholderTextColor={C.subtle} style={styles.offerInput} /><Text style={styles.offerInputSuffix}>NGN</Text></View>
        {priceGuide ? <>
          <Text style={styles.priceGuideText}>Typical in {locationArea || props.area || "your area"}: {formatNaira(priceGuide.min * 100)} – {formatNaira(priceGuide.max * 100)}{priceGuide.sampleLabel ? ` · ${priceGuide.sampleLabel}` : ""}</Text>
          <View style={styles.priceGaugeTrack}><View style={[styles.priceGaugeFill, { width: `${priceGaugePosition}%` }]} /><View style={[styles.priceGaugeMarker, { left: `${priceGaugePosition}%` }]} /></View>
          <View style={styles.priceGaugeLabels}><Text style={styles.smallMuted}>May be slow</Text><Text style={styles.priceGaugeFair}>Fair</Text><Text style={styles.smallMuted}>Quick</Text></View>
          <View style={styles.quickPriceWrap}>{quickPriceOptions.map((value) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: budgetInput.replace(/[,\s]/g, "") === String(value) }} onPress={() => setBudgetInput(String(value))} style={[styles.quickPriceChip, budgetInput.replace(/[,\s]/g, "") === String(value) && styles.quickPriceChipActive]}><Text style={[styles.quickPriceText, budgetInput.replace(/[,\s]/g, "") === String(value) && styles.quickPriceTextActive]}>{formatNaira(value * 100)}</Text></Pressable>)}</View>
          <Text style={styles.formFootnote}>Sample guide from the service playbook. Replace with verified local price data before launch.</Text>
        </> : <Text style={styles.formFootnote}>{serviceId === "market" ? "For market shopping, agree the helper's service fee separately from your shopping spending limit." : serviceId === "water" ? "The playbook sample only covers two 19 L drinking-water dispensers. Set an offer for this selection and confirm it with the helper." : serviceId === "laundry" ? "The playbook sample only covers a medium bag. Set an offer for this bag size and confirm it with the helper." : "No sample price guide is available for this selection. Agree the amount with the helper."}</Text>}
      </View>}
      <View style={styles.detailCard}>
        <Text style={styles.sectionTitle}>Summary</Text>
        <DetailRow label="Service" value={`${selectedService.shortName} · ${serviceId === "gas" ? selectedOptions[0] ?? "12.5 kg" : serviceId === "water" ? waterType : serviceId === "laundry" ? laundryService : serviceId === "cleaning" ? cleaningPlaceType : serviceId === "waste" ? wasteType : serviceId === "market" ? `${marketItems.length} list item${marketItems.length === 1 ? "" : "s"}` : selectedOptions[0] ?? "Service details"}`} />
        <DetailRow label="Details" value={finalDescription} />
        <DetailRow label="Address" value={address} />
        <DetailRow label="When" value={preferredWindow} />
        {!quoteFirst ? <DetailRow label="Your opening offer" value={budgetMinor ? formatNaira(budgetMinor) : "Not set"} /> : null}
      </View>
      {!location ? <View style={styles.backendDependencyNote}><Ionicons name="information-circle-outline" size={18} color={C.amber} /><Text style={styles.backendDependencyText}>The saved address is ready, but the current request API still requires device GPS coordinates to send. Use “Use my current location” on the previous step for now.</Text></View> : null}
      <View style={styles.priceTrustNote}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.sectionTitle}>No payment is due now</Text><Text style={styles.noticeText}>You agree the final price with the helper. Payment is requested only after the service is completed and you confirm it.</Text></View></View>
      {quoteFirst ? <AppButton label="Request a quote" icon="arrow-forward" onPress={() => { void submitRequest(); }} /> : <AppButton label={submitting ? "Sending request…" : "Send request"} icon="arrow-forward" loading={submitting} disabled={submitting || !location || !address.trim() || budgetMinor < 10000} onPress={() => { void submitRequest(); }} />}
      <Text style={styles.formFootnote}>{props.liveAccount ? "Your request will be sent to nearby approved helpers after submission." : "Local preview only. No helper will receive this request on another device."}</Text>
    </ScrollView>
  </KeyboardAvoidingView>;

  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="New request" onBack={props.onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      {stepTrack(1)}
      <Text style={styles.requestStepEyebrow}>STEP 1 OF 3 · DETAILS</Text>
      <View style={styles.selectedServiceSummary}><ServiceIcon service={selectedService} size={22} /><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{selectedService.name}</Text><Text style={styles.rowSub}>{selectedService.description}</Text></View><Text style={styles.reviewPriceLabel}>{quoteFirst ? "Quote first" : "Offer price"}</Text></View>
      <Text style={styles.formTitle}>{serviceId === "gas" ? "Tell us about your gas delivery" : serviceId === "water" ? "Tell us about your water delivery" : serviceId === "laundry" ? "What do you need washed?" : serviceId === "cleaning" ? "Tell us about your space" : serviceId === "waste" ? "What needs collecting?" : serviceId === "market" ? "What should we shop for?" : `What do you need for ${selectedService.shortName.toLowerCase()}?`}</Text>
      <Text style={styles.formSubtitle}>{serviceId === "market" ? "Build your list and set the most the shopper may spend. The helper's service fee is separate." : "Choose the options that fit. You can add more detail below."}</Text>
      {serviceId === "gas" ? <View style={styles.detailCard}>
        <Text style={styles.inputLabel}>Cylinder size</Text>
        <View style={styles.quickOptionWrap}>{["3 kg", "6 kg", "12.5 kg", "25 kg"].map((size) => {
          const guide = ({ "3 kg": "₦4,000–5,000", "6 kg": "₦8,000–9,500", "12.5 kg": "₦16,000–19,000", "25 kg": "₦32,000–38,000" } as Record<string, string>)[size];
          const selected = (selectedOptions[0] ?? "12.5 kg") === size;
          return <Pressable key={size} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setSelectedOptions([size])} style={[styles.quickOptionChip, selected && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, selected && styles.quickOptionTextSelected]}>{size}</Text><Text style={[styles.smallMuted, selected && { color: "#EAF4ED" }]}>{guide}</Text></Pressable>;
        })}</View>
        <Text style={styles.formFootnote}>Sample price guide shown in the playbook for Yaba. Confirm the current price with your helper.</Text>
        <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>How many cylinders?</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease cylinder quantity" disabled={quantity <= 1} onPress={() => setQuantity((value) => Math.max(1, value - 1))} style={[styles.quantityButton, quantity <= 1 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{quantity}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase cylinder quantity" onPress={() => setQuantity((value) => value + 1)} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View>
        <Text style={styles.inputLabel}>Delivery access</Text>
        <View style={styles.quickOptionWrap}>{["Ground floor", "Upstairs", "Gate delivery"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: gasAccess === option }} onPress={() => setGasAccess(option)} style={[styles.quickOptionChip, gasAccess === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, gasAccess === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: emptyCylinderSwap }} onPress={() => setEmptyCylinderSwap((value) => !value)} style={styles.swapOptionRow}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>I have an empty cylinder to swap</Text><Text style={styles.rowSub}>The helper takes the empty one back. It may cost less.</Text></View><View style={[styles.toggleTrack, emptyCylinderSwap && styles.toggleTrackActive]}><View style={[styles.toggleThumb, emptyCylinderSwap && styles.toggleThumbActive]} /></View></Pressable>
      </View> : null}
      {serviceId === "water" ? <View style={styles.detailCard}>
        <Text style={styles.inputLabel}>What kind of water?</Text>
        <View style={styles.quickOptionWrap}>{["Drinking water", "Tank / borehole"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: waterType === option }} onPress={() => setWaterType(option)} style={[styles.quickOptionChip, waterType === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, waterType === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.inputLabel}>Choose a container</Text>
        <View style={styles.quickOptionWrap}>{["Dispenser bottle · 19 L", "Jerrycan · 25 L", "Tank refill · 1,000 L", "Tanker · 5,000 L"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: waterContainer === option }} onPress={() => setWaterContainer(option)} style={[styles.quickOptionChip, waterContainer === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, waterContainer === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>How many?</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease water quantity" disabled={quantity <= 1} onPress={() => setQuantity((value) => Math.max(1, value - 1))} style={[styles.quantityButton, quantity <= 1 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{quantity}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase water quantity" onPress={() => setQuantity((value) => value + 1)} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View>
        <Text style={styles.inputLabel}>Delivery access</Text>
        <View style={styles.quickOptionWrap}>{["Ground floor", "Upstairs", "Needs long hose"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: waterAccess === option }} onPress={() => setWaterAccess(option)} style={[styles.quickOptionChip, waterAccess === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, waterAccess === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.formFootnote}>Playbook sample: 2 dispenser bottles typically ₦2,000–₦3,000. Actual local prices may differ.</Text>
      </View> : null}
      {serviceId === "laundry" ? <View style={styles.detailCard}>
        <Text style={styles.inputLabel}>What do you need?</Text>
        <View style={styles.quickOptionWrap}>{["Wash & fold", "Wash & iron", "Iron only"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: laundryService === option }} onPress={() => setLaundryService(option)} style={[styles.quickOptionChip, laundryService === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, laundryService === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.inputLabel}>Pick a bag size</Text>
        <View style={styles.quickOptionWrap}>{[{label:"Small",hint:"~8 items"},{label:"Medium",hint:"~15 items"},{label:"Large",hint:"~25 items"}].map((option) => <Pressable key={option.label} accessibilityRole="radio" accessibilityState={{ selected: laundryBagSize === option.label }} onPress={() => setLaundryBagSize(option.label)} style={[styles.quickOptionChip, laundryBagSize === option.label && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, laundryBagSize === option.label && styles.quickOptionTextSelected]}>{option.label}</Text><Text style={[styles.smallMuted, laundryBagSize === option.label && { color: "#EAF4ED" }]}>{option.hint}</Text></Pressable>)}</View>
        <Text style={styles.inputLabel}>Add-ons</Text>
        <View style={styles.quickOptionWrap}>{["Starch", "Hang dry", "Stain care"].map((option) => { const selected = laundryAddOns.includes(option); return <Pressable key={option} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => setLaundryAddOns((previous) => selected ? previous.filter((item) => item !== option) : [...previous, option])} style={[styles.quickOptionChip, selected && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, selected && styles.quickOptionTextSelected]}>{option}</Text></Pressable>; })}</View>
        <Text style={styles.inputLabel}>Return in</Text>
        <View style={styles.quickOptionWrap}>{["48 hours", "24 hours", "Same day"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: laundryReturn === option }} onPress={() => setLaundryReturn(option)} style={[styles.quickOptionChip, laundryReturn === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, laundryReturn === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.formFootnote}>Sample playbook guide: ₦3,500–₦4,500 for a medium bag. Final offer is set on the next step.</Text>
      </View> : null}
      {serviceId === "cleaning" ? <View style={styles.detailCard}>
        <Text style={styles.inputLabel}>Type of place</Text>
        <View style={styles.quickOptionWrap}>{["Flat", "Duplex", "Office", "Shop"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: cleaningPlaceType === option }} onPress={() => setCleaningPlaceType(option)} style={[styles.quickOptionChip, cleaningPlaceType === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, cleaningPlaceType === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>Bedrooms</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease bedrooms" disabled={cleaningBedrooms <= 0} onPress={() => setCleaningBedrooms((value) => Math.max(0, value - 1))} style={[styles.quantityButton, cleaningBedrooms <= 0 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{cleaningBedrooms}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase bedrooms" onPress={() => setCleaningBedrooms((value) => Math.min(30, value + 1))} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View>
        <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>Bathrooms</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease bathrooms" disabled={cleaningBathrooms <= 0} onPress={() => setCleaningBathrooms((value) => Math.max(0, value - 1))} style={[styles.quantityButton, cleaningBathrooms <= 0 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{cleaningBathrooms}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase bathrooms" onPress={() => setCleaningBathrooms((value) => Math.min(30, value + 1))} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View>
        <Text style={styles.inputLabel}>Clean type</Text>
        <View style={{ gap: 8 }}>{[{label:"Standard",hint:"Dust, floors and kitchen"},{label:"Deep clean",hint:"Inside cupboards and detailed scrubbing"},{label:"Move in / out",hint:"Cleaning an empty property"}].map((option) => <Pressable key={option.label} accessibilityRole="radio" accessibilityState={{ selected: cleaningType === option.label }} onPress={() => setCleaningType(option.label)} style={[styles.swapOptionRow, cleaningType === option.label && { borderColor: C.primary, backgroundColor: C.primarySoft }]}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{option.label}</Text><Text style={styles.rowSub}>{option.hint}</Text></View><Ionicons name={cleaningType === option.label ? "radio-button-on" : "radio-button-off"} size={19} color={cleaningType === option.label ? C.primary : C.subtle} /></Pressable>)}</View>
        <Text style={styles.inputLabel}>Extras</Text>
        <View style={styles.quickOptionWrap}>{["Inside fridge", "Windows", "Balcony"].map((option) => { const selected = cleaningExtras.includes(option); return <Pressable key={option} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleCleaningExtra(option)} style={[styles.quickOptionChip, selected && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, selected && styles.quickOptionTextSelected]}>{option}</Text></Pressable>; })}</View>
        <View style={styles.preferenceGroup}><View style={styles.preferenceRow}><View style={{ flex: 1 }}><Text style={styles.preferenceTitle}>Helper brings supplies</Text><Text style={styles.preferenceDetail}>Ask the helper to bring cleaning products.</Text></View><Switch accessibilityLabel="Helper brings cleaning supplies" value={cleaningSupplies} onValueChange={setCleaningSupplies} trackColor={{ false: "#D8DED9", true: "#9DCBB0" }} thumbColor={cleaningSupplies ? C.primary : "#FFFFFF"} /></View><View style={styles.preferenceRow}><View style={{ flex: 1 }}><Text style={styles.preferenceTitle}>Would you prefer weekly cleaning?</Text><Text style={styles.preferenceDetail}>This records your preference; it does not create a recurring booking.</Text></View><Switch accessibilityLabel="Prefer weekly cleaning" value={cleaningWeekly} onValueChange={setCleaningWeekly} trackColor={{ false: "#D8DED9", true: "#9DCBB0" }} thumbColor={cleaningWeekly ? C.primary : "#FFFFFF"} /></View></View>
      </View> : null}
      {serviceId === "waste" ? <View style={styles.detailCard}>
        <Text style={styles.inputLabel}>What needs collecting?</Text>
        <View style={styles.quickOptionWrap}>{["Household bags", "Bulky waste"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: wasteType === option }} onPress={() => setWasteType(option)} style={[styles.quickOptionChip, wasteType === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, wasteType === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.inputLabel}>Collection need</Text>
        <View style={styles.quickOptionWrap}>{["Regular rubbish", "One-time clear-out", "After a move or repair", "Regular pickup"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: wasteReason === option }} onPress={() => { setWasteReason(option); if (option === "Regular pickup") setWasteWeekly(true); }} style={[styles.quickOptionChip, wasteReason === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, wasteReason === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.inputLabel}>Bag size</Text>
        <View style={styles.quickOptionWrap}>{["Small", "Standard", "Large"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: wasteBagSize === option }} onPress={() => setWasteBagSize(option)} style={[styles.quickOptionChip, wasteBagSize === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, wasteBagSize === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>{wasteType === "Bulky waste" ? "Number of bulky items" : "Number of bags"}</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease waste quantity" disabled={quantity <= 1} onPress={() => setQuantity((value) => Math.max(1, value - 1))} style={[styles.quantityButton, quantity <= 1 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{quantity}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase waste quantity" onPress={() => setQuantity((value) => Math.min(100, value + 1))} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View>
        <Text style={styles.inputLabel}>Where should we collect from?</Text>
        <View style={styles.quickOptionWrap}>{["At the gate", "Inside compound", "Bin area"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: wasteCollectionPoint === option }} onPress={() => setWasteCollectionPoint(option)} style={[styles.quickOptionChip, wasteCollectionPoint === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, wasteCollectionPoint === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        <View style={styles.preferenceGroup}><View style={styles.preferenceRow}><View style={{ flex: 1 }}><Text style={styles.preferenceTitle}>Make it weekly</Text><Text style={styles.preferenceDetail}>Records a weekly collection preference only; it does not schedule future visits.</Text></View><Switch accessibilityLabel="Prefer weekly waste collection" value={wasteWeekly} onValueChange={setWasteWeekly} trackColor={{ false: "#D8DED9", true: "#9DCBB0" }} thumbColor={wasteWeekly ? C.primary : "#FFFFFF"} /></View></View>
        {wasteType === "Bulky waste" ? <View style={{ marginTop: 12, gap: 8 }}><AppButton label={wastePhotoUri ? "Change bulky-item photo" : "Add photo of bulky items"} icon="camera-outline" variant="secondary" onPress={() => { void pickWastePhoto(); }} />{wastePhotoUri ? <><Image source={{ uri: wastePhotoUri }} style={{ width: 112, height: 112, borderRadius: 14 }} /><AppButton label="Remove photo" icon="trash-outline" variant="quiet" compact onPress={() => setWastePhotoUri(null)} /></> : null}<Text style={styles.formFootnote}>Photo preview only: request photo uploads are not connected yet, so this image will stay on your phone and will not be sent to the helper.</Text></View> : null}
      </View> : null}
      {serviceId === "market" ? <View style={styles.detailCard}>
        <Text style={styles.inputLabel}>Shopping list</Text>
        {marketItems.length ? <View style={{ gap: 8, marginBottom: 10 }}>{marketItems.map((item, index) => <View key={`${item.name}-${index}`} style={{ flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 7 }}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{item.name}</Text><Text style={styles.rowSub}>{item.quantity}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`} onPress={() => setMarketItems((previous) => previous.filter((_, itemIndex) => itemIndex !== index))} hitSlop={8}><Ionicons name="trash-outline" size={17} color={C.danger} /></Pressable></View>)}</View> : <Text style={styles.cardSub}>Add each item and the amount you need.</Text>}
        <TextInput accessibilityLabel="Shopping item" value={marketItemName} onChangeText={setMarketItemName} placeholder="e.g. Tomatoes" placeholderTextColor={C.subtle} style={styles.textInput} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}><View style={{ flex: 1 }}><TextInput accessibilityLabel="Shopping item quantity" value={marketItemQuantity} onChangeText={setMarketItemQuantity} placeholder="Quantity e.g. 1 basket" placeholderTextColor={C.subtle} style={styles.textInput} /></View><AppButton label="Add item" icon="add" compact variant="secondary" onPress={addMarketItem} /></View>
        <Text style={styles.inputLabel}>Spending cap</Text>
        <TextInput accessibilityLabel="Shopping spending cap in naira" value={marketSpendingCap} onChangeText={(value) => setMarketSpendingCap(value.replace(/[^0-9,]/g, ""))} keyboardType="number-pad" placeholder="₦ 15,000" placeholderTextColor={C.subtle} style={styles.textInput} />
        <Text style={styles.formFootnote}>The shopper must not spend above this amount. Set the helper's service fee separately on the next step.</Text>
        <View style={styles.preferenceGroup}><View style={styles.preferenceRow}><View style={{ flex: 1 }}><Text style={styles.preferenceTitle}>Allow substitutions</Text><Text style={styles.preferenceDetail}>{marketAllowSubstitutions ? "The helper should ask you first if unsure." : "Do not replace items on this list."}</Text></View><Switch accessibilityLabel="Allow shopping substitutions" value={marketAllowSubstitutions} onValueChange={setMarketAllowSubstitutions} trackColor={{ false: "#D8DED9", true: "#9DCBB0" }} thumbColor={marketAllowSubstitutions ? C.primary : "#FFFFFF"} /></View></View>
        <Text style={styles.inputLabel}>Shop at</Text>
        <View style={styles.quickOptionWrap}>{["Nearest market", "Supermarket"].map((option) => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: marketShopAt === option }} onPress={() => setMarketShopAt(option)} style={[styles.quickOptionChip, marketShopAt === option && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, marketShopAt === option && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
      </View> : null}
      {!hasDedicatedServiceForm ? <>
        <Text style={styles.inputLabel}>Choose the options that fit</Text>
        <View style={styles.quickOptionWrap}>{quickOptions.map((option) => <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selectedOptions.includes(option) }} key={option} onPress={() => toggleQuickOption(option)} style={[styles.quickOptionChip, selectedOptions.includes(option) && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, selectedOptions.includes(option) && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
        {showQuantity ? <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>Quantity</Text><Text style={styles.rowSub}>How many items?</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease quantity" disabled={quantity <= 1} onPress={() => setQuantity((value) => Math.max(1, value - 1))} style={[styles.quantityButton, quantity <= 1 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{quantity}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase quantity" onPress={() => setQuantity((value) => value + 1)} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View> : null}
      </> : null}
      <Text style={styles.inputLabel}>Anything else the helper should know? <Text style={styles.smallMuted}>(optional)</Text></Text>
      <TextInput accessibilityLabel="Describe the service you need" value={description} onChangeText={setDescription} placeholder="Add special instructions or preferences…" placeholderTextColor={C.subtle} multiline style={[styles.textInput, styles.multilineInput]} textAlignVertical="top" />
      <AppButton label="Continue" icon="arrow-forward" onPress={continueFromDetails} />
    </ScrollView>
  </KeyboardAvoidingView>;
}

function RoutineComposeScreen(props: {
  routine: Routine | null;
  addresses: string[];
  onBack: () => void;
  liveAccount?: boolean;
  onSave: (input: { serviceId: string; title: string; address: string; frequency: string; nextDate: string; scheduledAt: string }) => void | Promise<void>;
}) {
  const isTemplate = Boolean(props.routine?.id.startsWith("template-"));
  const isEditingExisting = Boolean(props.routine && !isTemplate);
  const [serviceId, setServiceId] = useState(props.routine?.serviceId ?? SERVICES[0].id);
  const [title, setTitle] = useState(props.routine?.title ?? "");
  const [address, setAddress] = useState(props.routine?.address ?? props.addresses[0] ?? "");
  const [frequency, setFrequency] = useState(props.routine?.frequency ?? "Weekly");
  const [firstRun, setFirstRun] = useState(() => {
    const current = props.routine?.scheduledAt ? new Date(props.routine.scheduledAt) : new Date();
    if (Number.isNaN(current.getTime())) { const fallback = new Date(); fallback.setDate(fallback.getDate() + 1); fallback.setHours(9, 0, 0, 0); return fallback; }
    if (!props.routine?.scheduledAt) { current.setDate(current.getDate() + 1); current.setHours(9, 0, 0, 0); }
    return current;
  });
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  useEffect(() => {
    const routine = props.routine;
    setServiceId(routine?.serviceId ?? SERVICES[0].id);
    setTitle(routine?.title ?? "");
    setAddress(routine?.address ?? props.addresses[0] ?? "");
    setFrequency(routine?.frequency ?? "Weekly");
    const next = routine?.scheduledAt ? new Date(routine.scheduledAt) : new Date();
    if (!routine?.scheduledAt || !Number.isFinite(next.getTime())) {
      next.setDate(next.getDate() + 1);
      next.setHours(9, 0, 0, 0);
    }
    setFirstRun(next);
    setShowDatePicker(false);
    setShowTimePicker(false);
    setSaving(false);
    saveLock.current = false;
  }, [props.routine?.id, props.routine?.serviceId, props.routine?.title, props.routine?.address, props.routine?.frequency, props.routine?.scheduledAt, props.addresses[0]]);
  const nextDate = firstRun.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <BackHeader title={isEditingExisting ? "Edit routine" : "New routine"} onBack={props.onBack} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
        <Text style={styles.formTitle}>{isEditingExisting ? "Update your schedule." : "Set up regular help."}</Text>
        <Text style={styles.formSubtitle}>Choose what you need and how often. Each visit is a separate request matched to an available helper.</Text>
        <Text style={styles.inputLabel}>Service</Text>
        <View style={styles.allServicesGrid}>
          {SERVICES.map((service) => (
            <Pressable accessibilityRole="radio" accessibilityState={{ selected: serviceId === service.id }} accessibilityLabel={service.name} key={service.id} onPress={() => setServiceId(service.id)} style={[styles.chooseService, serviceId === service.id && styles.chooseServiceSelected]}>
              <ServiceIcon service={service} size={19} />
              <Text style={[styles.chooseServiceText, serviceId === service.id && styles.chooseServiceTextSelected]}>{service.shortName}</Text>
              {serviceId === service.id ? <Ionicons name="checkmark-circle" size={16} color={C.primary} /> : null}
            </Pressable>
          ))}
        </View>
        <Text style={styles.inputLabel}>Give this routine a name</Text>
        <TextInput accessibilityLabel="Routine name" value={title} onChangeText={setTitle} placeholder="e.g. Weekly waste collection" placeholderTextColor={C.subtle} style={styles.textInput} />
        <Text style={styles.inputLabel}>Service address</Text>
        <TextInput accessibilityLabel="Routine service address" value={address} onChangeText={setAddress} placeholder="Enter the service address" placeholderTextColor={C.subtle} style={styles.textInput} />
        {props.addresses.length > 1 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedAddressChips}>{props.addresses.map((saved) => <Pressable accessibilityRole="button" key={saved} onPress={() => setAddress(saved)} style={styles.savedAddressChip}><Ionicons name="bookmark-outline" size={13} color={C.primary} /><Text numberOfLines={1} style={styles.savedAddressText}>{saved}</Text></Pressable>)}</ScrollView> : null}
        <Text style={styles.inputLabel}>How often?</Text>
        <View style={styles.windowOptions}>{["Weekly", "Every 2 weeks", "Monthly"].map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: frequency === option }} key={option} onPress={() => setFrequency(option)} style={[styles.windowOption, frequency === option && styles.windowOptionActive]}><Text style={[styles.windowOptionText, frequency === option && styles.windowOptionTextActive]}>{option}</Text></Pressable>)}</View>
        <Text style={styles.inputLabel}>First visit</Text>
        <View style={styles.dateTimeCard}>
          <Pressable accessibilityRole="button" onPress={() => { setShowTimePicker(false); setShowDatePicker(true); }} style={styles.dateTimeAction}><Ionicons name="calendar-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.dateTimeLabel}>Date</Text><Text style={styles.dateTimeValue}>{firstRun.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "long", year: "numeric" })}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
          <Pressable accessibilityRole="button" onPress={() => { setShowDatePicker(false); setShowTimePicker(true); }} style={styles.dateTimeAction}><Ionicons name="time-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.dateTimeLabel}>Time</Text><Text style={styles.dateTimeValue}>{firstRun.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
          {showDatePicker ? <DateTimePicker value={firstRun} mode="date" minimumDate={new Date()} display="default" onChange={(event, value) => { setShowDatePicker(false); if (event.type !== "dismissed" && value) { const next = new Date(firstRun); next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate()); setFirstRun(next); } }} /> : null}
          {showTimePicker ? <DateTimePicker value={firstRun} mode="time" display="default" onChange={(event, value) => { setShowTimePicker(false); if (event.type !== "dismissed" && value) { const next = new Date(firstRun); next.setHours(value.getHours(), value.getMinutes(), 0, 0); setFirstRun(next); } }} /> : null}
        </View>
        <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>A routine is a schedule, not a standing booking. We'll still confirm each visit through the usual request and helper-matching process.</Text></View>
        <AppButton label={saving ? "Saving…" : isEditingExisting ? "Save changes" : "Save routine"} icon="checkmark" disabled={saving} loading={saving} onPress={() => {
          if (saveLock.current) return;
          if (!title.trim()) { Alert.alert("Add a routine name", "Give this schedule a short name so you can recognise it later."); return; }
          if (!address.trim()) { Alert.alert("Add an address", "Enter or choose where the service should happen."); return; }
          if (!Number.isFinite(firstRun.getTime()) || firstRun.getTime() <= Date.now()) { Alert.alert("Choose a future visit", "The first visit must be a valid date and time in the future."); return; }
          saveLock.current = true;
          setSaving(true);
          void (async () => {
            try { await props.onSave({ serviceId, title: title.trim(), address: address.trim(), frequency, nextDate, scheduledAt: firstRun.toISOString() }); }
            catch (error) { Alert.alert("Routine not saved", error instanceof Error ? error.message : "Please check your connection and try again."); }
            finally { saveLock.current = false; setSaving(false); }
          })();
        }} />
        <Text style={styles.formFootnote}>{props.liveAccount ? "Your recurring schedule is saved to your account. Each visit will follow the normal request process." : "Saved on this device in the current frontend preview."}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function MatchingPulse({ area }: { area: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1050, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.55] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });
  return <View style={styles.matchingSummaryCard}>
    <View style={styles.matchingSummaryIcon}>
      <Animated.View style={{ position: "absolute", width: 38, height: 38, borderRadius: 19, backgroundColor: C.primary, opacity, transform: [{ scale }] }} />
      <View style={styles.matchingSummaryPin}><Ionicons name="location" size={19} color="#FFFFFF" /></View>
    </View>
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={styles.matchingSummaryTitle}>Finding your helper</Text>
      <Text style={styles.matchingSummaryText}>Usually under 5 minutes. Checking approved helpers near {area || "your area"}.</Text>
    </View>
    <ActivityIndicator color={C.primary} />
  </View>;
}

function ProgressSteps({ status }: { status: RequestStatus }) {
  const steps = ["Received", "Helper assigned", "On the way", "In progress", "Ready to confirm", "Completed"];
  const current = status === "matching" ? 0 : status === "assigned" ? 1 : status === "on_the_way" ? 2 : status === "in_progress" ? 3 : status === "awaiting_confirmation" ? 4 : status === "completed" ? 5 : -1;
  return <View style={styles.progressSteps}>{steps.map((step, index) => <View key={step} style={styles.progressStep}><View style={[styles.progressStepDot, index <= current && styles.progressStepDone]}>{index < current ? <Ionicons name="checkmark" size={11} color="#FFFFFF" /> : null}</View>{index < steps.length - 1 ? <View style={[styles.progressStepLine, index < current && styles.progressStepLineDone]} /> : null}<Text style={[styles.progressStepText, index <= current && styles.progressStepTextDone]}>{step}</Text></View>)}</View>;
}

function CustomerRequestProgress({ status }: { status: RequestStatus }) {
  const steps = ["Sent", "Matched", "On the way", "Working", "Done"];
  const current = status === "matching" ? 1 : status === "assigned" ? 1 : status === "on_the_way" ? 2 : status === "in_progress" ? 3 : status === "awaiting_confirmation" ? 4 : status === "completed" ? 5 : -1;
  return <View style={styles.requestProgressRow}>{steps.map((step, index) => <View key={step} style={styles.requestProgressItem}>
    <View style={styles.requestProgressNodeRow}>
      <View style={[styles.requestProgressDot, index < current && styles.requestProgressDotDone, index === current && styles.requestProgressDotCurrent]}>{index < current ? <Ionicons name="checkmark" size={10} color="#FFFFFF" /> : null}</View>
      {index < steps.length - 1 ? <View style={[styles.requestProgressConnector, index < current && styles.requestProgressConnectorDone]} /> : null}
    </View>
    <Text numberOfLines={2} style={[styles.requestProgressLabel, index <= current && styles.requestProgressLabelActive]}>{step}</Text>
  </View>)}</View>;
}
function RequestDetailStatusPill({ status, label }: { status: RequestStatus; label?: string }) {
  const hasOffers = Boolean(label?.toLowerCase().includes("offer"));
  const tone = status === "matching" && !hasOffers ? "amber" : status === "cancelled" ? "danger" : ["assigned", "on_the_way", "in_progress"].includes(status) ? "blue" : "mint";
  const backgroundColor = tone === "amber" ? C.amberSoft : tone === "danger" ? C.dangerSoft : tone === "blue" ? C.blueSoft : C.primarySoft;
  const color = tone === "amber" ? C.amber : tone === "danger" ? C.danger : tone === "blue" ? C.blue : C.primary;
  return <View style={[styles.statusPill, { backgroundColor }]}><View style={[styles.statusDot, { backgroundColor: color }]} /><Text style={[styles.statusText, { color }]}>{label ?? statusLabel(status)}</Text></View>;
}
function DetailRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>;
}

function RequestChatsList(props: {
  chats: RemoteRequestChat[]; loading: boolean; onRefresh: () => void; onOpen: (requestOfferId: string) => void;
}) {
  return <View style={{ gap: 10 }}>
    <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Helpers</Text><Pressable accessibilityRole="button" accessibilityLabel="Refresh chats" onPress={props.onRefresh}><Ionicons name="refresh-outline" size={19} color={C.primary} /></Pressable></View>
    {props.loading && !props.chats.length ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your conversations…</Text></View>
      : props.chats.length ? props.chats.map((chat) => <Pressable key={chat.chat_id} accessibilityRole="button" onPress={() => props.onOpen(chat.request_offer_id)} style={({ pressed }) => [styles.supportCaseCard, pressed && styles.pressed]}>
        <Avatar initials={(chat.counterpart_name || "NH").split(" ").map((part) => part[0]).slice(0,2).join("").toUpperCase()} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>{chat.counterpart_name}</Text>
            <Text style={styles.smallMuted}>{formatTime(chat.last_message_at)}</Text>
          </View>
          <Text style={styles.cardSub} numberOfLines={1}>{chat.task_title}</Text>
          <Text style={styles.cardSub} numberOfLines={2}>{chat.last_message_type === "price_offer" ? "Price offer · " : ""}{chat.last_message}</Text>
          {chat.agreed_price_minor != null ? <Text style={{ color: C.primary, fontSize: 12, fontWeight: "700" }}>Agreed · {formatNaira(chat.agreed_price_minor)}</Text> : null}
        </View>
        <Ionicons name="chevron-forward" size={17} color={C.subtle} />
      </Pressable>)
      : <View style={styles.messageEmptyCard}><View style={styles.messageEmptyIcon}><Ionicons name="chatbubbles-outline" size={24} color={C.primary} /></View><Text style={styles.cardTitle}>No chats yet</Text><Text style={styles.cardSub}>Open Chat on a request offer to start a private conversation. Your messages and price offers will stay together here.</Text></View>}
  </View>;
}

function RequestChatScreen(props: {
  chat: RemoteRequestChat | null; messages: RemoteRequestChatMessage[]; loading: boolean; sending: boolean; currentUserId: string | null;
  onBack: () => void; onRefresh: () => void; onSend: (message: string) => Promise<void>;
  onRealtimeMessage: (message: RemoteRequestChatMessage) => void;
  onAcceptPrice: () => Promise<void>; onCounterPrice: (amountMinor: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [counterInput, setCounterInput] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  useEffect(() => {
    if (!props.chat?.chat_id) return;
    return subscribeToRequestChatMessages(props.chat.chat_id, props.onRealtimeMessage);
  }, [props.chat?.chat_id]);
  const send = async () => {
    const message = draft.trim();
    if (!message || props.sending || !props.chat?.can_send) return;
    try { await props.onSend(message); setDraft(""); }
    catch { /* The parent reports a failed send and keeps the draft available. */ }
  };
  const accept = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try { await props.onAcceptPrice(); }
    catch (error) { Alert.alert("Price not accepted", error instanceof Error ? error.message : "Refresh the conversation and try again."); }
    finally { setActionBusy(false); }
  };
  const counter = async () => {
    const amount = Number(counterInput.replace(/[\s,]/g, ""));
    const minor = Math.round(amount * 100);
    if (!Number.isFinite(minor) || minor < 10000) { Alert.alert("Check your counteroffer", "Enter an amount of at least ₦100."); return; }
    if (actionBusy) return;
    setActionBusy(true);
    try { await props.onCounterPrice(minor); setCounterInput(""); }
    catch (error) { Alert.alert("Counteroffer not sent", error instanceof Error ? error.message : "Refresh the conversation and try again."); }
    finally { setActionBusy(false); }
  };
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Chat" onBack={props.onBack} />
    {props.chat ? <View style={{ paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Avatar initials={(props.chat.counterpart_name || "NH").split(" ").map((part) => part[0]).slice(0,2).join("").toUpperCase()} />
        <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{props.chat.counterpart_name}</Text><Text style={styles.rowSub}>{props.chat.task_title} · Private request chat</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh conversation" onPress={props.onRefresh}><Ionicons name="refresh-outline" size={19} color={C.primary} /></Pressable>
      </View>
      {props.chat.agreed_price_minor != null ? <Text style={{ color: C.primary, fontSize: 13, fontWeight: "700", marginTop: 9 }}>Agreed price · {formatNaira(props.chat.agreed_price_minor)}</Text> : <Text style={styles.formFootnote}>Discuss the service and agree on the price here. Your address and phone number are not exposed in this chat.</Text>}
    </View> : null}
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}>
      {props.loading ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Opening your private conversation…</Text></View> : !props.chat ? <EmptyState icon="chatbubble-ellipses-outline" title="Chat unavailable" detail="Go back to Messages and open a request conversation again." /> : null}
      {props.chat && props.messages.length === 0 ? <View style={{ alignItems: "center", paddingVertical: 28, gap: 8 }}><Ionicons name="chatbubbles-outline" size={31} color={C.primary} /><Text style={styles.cardTitle}>Start the conversation</Text><Text style={styles.cardSub}>Ask questions, clarify the job and discuss the price before agreeing.</Text></View> : null}
      {props.messages.map((message) => {
        const own = message.sender_id != null && message.sender_id === props.currentUserId;
        const meta = message.metadata ?? {};
        const senderRole = String(meta.sender_role ?? "");
        const proposalStatus = String(meta.status ?? "");
        const amountMinor = Number(meta.amount_minor ?? 0);
        const actionable = message.message_type === "price_offer" && proposalStatus === "pending" && senderRole !== props.chat?.actor_role && props.chat?.can_send && amountMinor >= 10000;
        if (message.message_type === "system") return <View key={message.id} style={{ alignSelf: "center", paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, backgroundColor: C.primarySoft, maxWidth: "92%" }}><Text style={{ color: C.primary, fontSize: 12, textAlign: "center", fontWeight: "600" }}>{message.body}{amountMinor > 0 ? ` · ${formatNaira(amountMinor)}` : ""}</Text></View>;
        if (message.message_type === "price_offer") return <View key={message.id} style={{ alignSelf: own ? "flex-end" : "flex-start", width: "88%", borderRadius: 16, backgroundColor: own ? C.primarySoft : C.surface, borderWidth: 1, borderColor: C.line, padding: 13, gap: 7 }}>
          <Text style={{ color: C.secondary, fontSize: 11, fontWeight: "700" }}>{meta.origin === "customer_budget" ? (own ? "YOUR OPENING BUDGET" : "CUSTOMER'S OPENING BUDGET") : (own ? "YOUR PRICE OFFER" : (senderRole === "helper" ? "HELPER'S PRICE OFFER" : "CUSTOMER'S COUNTEROFFER"))}</Text>
          <Text style={{ fontSize: 22, fontWeight: "800", color: C.primary }}>{formatNaira(amountMinor)}</Text>
          <Text style={{ color: C.secondary, fontSize: 12 }}>{message.body} · {formatTime(message.created_at)}</Text>
          {actionable ? <>
            <AppButton label="Accept this price" icon="checkmark-circle-outline" loading={actionBusy} disabled={actionBusy} onPress={() => { void accept(); }} />
            <Text style={styles.inputLabel}>Or make a counteroffer (₦)</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TextInput accessibilityLabel="Counteroffer amount in naira" value={counterInput} onChangeText={(value) => setCounterInput(value.replace(/[^0-9.,]/g,""))} keyboardType="decimal-pad" placeholder="Enter amount" placeholderTextColor={C.subtle} style={[styles.textInput,{flex:1}]} />
              <AppButton label="Send" icon="send" compact loading={actionBusy} disabled={actionBusy || !counterInput} onPress={() => { void counter(); }} />
            </View>
          </> : <Text style={{ color: C.secondary, fontSize: 12, fontWeight: "600" }}>{proposalStatus === "accepted" ? "Price accepted" : proposalStatus === "countered" ? "A newer offer has been sent" : proposalStatus === "rejected" ? "Offer declined" : proposalStatus === "pending" ? "Waiting for the other person" : "Price offer"}</Text>}
        </View>;
        return <View key={message.id} style={{ alignSelf: own ? "flex-end" : "flex-start", maxWidth: "84%", backgroundColor: own ? C.primary : C.surfaceMuted, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, borderBottomRightRadius: own ? 5 : 16, borderBottomLeftRadius: own ? 16 : 5 }}>
          <Text style={{ color: own ? "#FFFFFF" : C.ink, fontSize: 14 }}>{message.body}</Text>
          <Text style={{ color: own ? "#DDEDE5" : C.secondary, fontSize: 10, marginTop: 5, textAlign: "right" }}>{formatTime(message.created_at)}</Text>
        </View>;
      })}
    </ScrollView>
    {props.chat?.can_send ? <View style={[styles.composerRow,{paddingHorizontal:12,paddingVertical:10,borderTopWidth:1,borderTopColor:C.line,backgroundColor:C.surface}]}>
      <TextInput accessibilityLabel="Write a chat message" value={draft} onChangeText={setDraft} placeholder="Message your neighbour…" placeholderTextColor={C.subtle} style={[styles.composerInput,{maxHeight:110}]} multiline />
      <Pressable accessibilityRole="button" accessibilityLabel="Send chat message" accessibilityState={{disabled:!draft.trim() || props.sending}} disabled={!draft.trim() || props.sending} onPress={() => { void send(); }} style={[styles.sendButton,(!draft.trim() || props.sending) && styles.buttonDisabled]}><Ionicons name="arrow-up" size={19} color="#FFFFFF" /></Pressable>
    </View> : <View style={{ padding: 13, backgroundColor: C.surfaceMuted, alignItems: "center" }}><Text style={styles.cardSub}>This request has ended. You can still read your chat history.</Text></View>}
  </KeyboardAvoidingView>;
}

// TODO(backend): Add a per-helper offer decline action; do not cancel the entire customer request as a substitute.
function CustomerPriceNegotiationPanel(props: {
  negotiation?: RemotePriceNegotiation | null;
  loading?: boolean;
  onRefresh: () => void;
  onOpenChat: (requestOfferId: string) => void;
  onAcceptPrice: (requestOfferId: string) => Promise<void>;
  onCounterPrice: (requestOfferId: string, amountMinor: number) => Promise<void>;
}) {
  const negotiation = props.negotiation;
  const [now, setNow] = useState(Date.now());
  const [counterInputs, setCounterInputs] = useState<Record<string, string>>({});
  const [counterExpanded, setCounterExpanded] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const accept = async (offerId: string) => {
    if (actionBusy) return;
    setActionBusy(offerId);
    try { await props.onAcceptPrice(offerId); }
    catch (error) { Alert.alert("Price not accepted", error instanceof Error ? error.message : "Refresh the request and try again."); }
    finally { setActionBusy(null); }
  };
  const sendCounter = async (offerId: string) => {
    const amount = Number((counterInputs[offerId] ?? "").replace(/[\s,]/g, ""));
    const amountMinor = Math.round(amount * 100);
    if (!Number.isFinite(amountMinor) || amountMinor < 10000) {
      Alert.alert("Check your counteroffer", "Enter an amount of at least ₦100.");
      return;
    }
    if (actionBusy) return;
    setActionBusy(offerId);
    try {
      await props.onCounterPrice(offerId, amountMinor);
      setCounterInputs((previous) => ({ ...previous, [offerId]: "" }));
      setCounterExpanded(null);
    } catch (error) { Alert.alert("Counteroffer not sent", error instanceof Error ? error.message : "Refresh the request and try again."); }
    finally { setActionBusy(null); }
  };
  const offers = negotiation?.offers ?? [];
  const expiryValues = offers.map((offer) => Date.parse(offer.expires_at)).filter(Number.isFinite);
  const activeExpiryValues = expiryValues.filter((value) => value > now);
  const nextExpiry = activeExpiryValues.length ? Math.min(...activeExpiryValues) : null;
  const nextRemaining = nextExpiry == null ? 0 : Math.max(0, nextExpiry - now);
  const nextMinutes = Math.floor(nextRemaining / 60000);
  const nextSeconds = Math.floor((nextRemaining % 60000) / 1000);
  const allOffersExpired = expiryValues.length > 0 && activeExpiryValues.length === 0;
  const openingOffer = negotiation?.customer_budget_minor ?? null;

  return <View style={styles.offersPanel}>
    <View style={styles.offersPanelHeader}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.offersPanelTitle}>{offers.length > 0 ? "Offers for you" : "Your offer"}</Text>
        {offers.length > 0 ? <Text style={styles.offersPanelSubtitle}>{offers.length} {offers.length === 1 ? "helper has" : "helpers have"} responded to your request</Text> : <Text style={styles.offersPanelSubtitle}>Your request is being matched with nearby helpers.</Text>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Refresh price offers" onPress={props.onRefresh} style={styles.iconButton}><Ionicons name="refresh-outline" size={18} color={C.primary} /></Pressable>
    </View>
    {activeExpiryValues.length > 0 ? <View style={styles.offersExpiryNotice}><Ionicons name="time-outline" size={14} color={C.amber} /><Text style={styles.offersExpiryText}>Expires in {String(nextMinutes).padStart(2, "0")}:{String(nextSeconds).padStart(2, "0")}</Text></View> : allOffersExpired ? <View style={styles.offersExpiredNotice}><Ionicons name="time-outline" size={14} color={C.danger} /><Text style={styles.offersExpiredText}>These offers have expired. Refresh to check for new offers.</Text></View> : null}
    {openingOffer != null && offers.length === 0 ? <View style={styles.offersOpeningPrice}><Text style={styles.offersOpeningLabel}>YOUR OPENING OFFER</Text><Text style={styles.offersOpeningValue}>{formatNaira(openingOffer)}</Text></View> : null}
    {props.loading || !negotiation ? <View style={styles.negotiationLoading}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading helper price offers…</Text></View> : offers.length === 0 ? <View style={styles.offersEmptyState}><Text style={styles.cardSub}>No helper offers yet. We’ll show each response here as soon as it arrives.</Text></View> : offers.map((offer) => {
      const proposal = offer.current_proposal;
      const helperHasCountered = proposal?.sender_role === "helper" && proposal.status === "pending";
      const customerWaiting = proposal?.sender_role === "customer" && proposal.status === "pending";
      const proposalAccepted = proposal?.status === "accepted";
      const proposalRejected = proposal?.status === "rejected";
      const expiresAt = Date.parse(offer.expires_at);
      const hasExpiry = Number.isFinite(expiresAt);
      const remainingMs = hasExpiry ? Math.max(0, expiresAt - now) : 0;
      const expired = hasExpiry && remainingMs <= 0;
      const priceMinor = proposal?.amount_minor ?? openingOffer;
      const priceAvailable = priceMinor != null;
      const acceptedOpeningPrice = !proposal && openingOffer != null;
      const knownHelper = HELPERS.find((helper) => helper.id === offer.helper_id && helper.approved && helper.photoChecked);
      const helperMeta = knownHelper ? [knownHelper.rating > 0 ? `★ ${knownHelper.rating.toFixed(1)}` : "", knownHelper.completedJobs > 0 ? `${knownHelper.completedJobs} jobs` : "", knownHelper.photoChecked ? "Verified" : ""].filter(Boolean).join(" · ") : "";
      const difference = proposal && openingOffer != null ? proposal.amount_minor - openingOffer : null;
      const responseLabel = proposalAccepted ? "Price accepted" : proposalRejected ? "Offer unavailable" : customerWaiting ? "Your counteroffer sent" : acceptedOpeningPrice ? "Accepted your exact price" : helperHasCountered ? "Price offer" : proposal ? "Price update" : "Offer received";
      const canAccept = !expired && priceAvailable && !customerWaiting && !proposalAccepted && !proposalRejected;
      const canCounter = !expired && helperHasCountered;
      return <View key={offer.request_offer_id} style={styles.offerListCard}>
        <View style={styles.offerListIdentityRow}>
          <Avatar initials={displayPersonInitials(offer.helper_name, "H")} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.offerListHelperName}>{displayPersonName(offer.helper_name, "Verified nearby helper")}</Text>
            {helperMeta ? <Text style={styles.offerListHelperMeta}>{helperMeta}</Text> : null}
          </View>
          <View style={[styles.offerStatePill, (acceptedOpeningPrice || proposalAccepted) && styles.offerStatePillAccepted, (expired || proposalRejected) && styles.offerStatePillExpired]}>
            <Text style={[styles.offerStateText, (acceptedOpeningPrice || proposalAccepted) && styles.offerStateTextAccepted, (expired || proposalRejected) && styles.offerStateTextExpired]}>{expired ? "Expired" : responseLabel}</Text>
          </View>
        </View>
        {priceAvailable ? <View style={styles.offerListPriceRow}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.offerListPriceLabel}>{proposal?.sender_role === "customer" ? "YOUR COUNTEROFFER" : acceptedOpeningPrice ? "ACCEPTED PRICE" : "PRICE OFFER"}</Text>
            <Text style={styles.offerListPrice}>{formatNaira(priceMinor!)}</Text>
            {openingOffer != null ? <Text style={styles.offerListYourPrice}>Your offer {formatNaira(openingOffer)}</Text> : null}
          </View>
          {difference != null ? <View style={styles.offerListDifference}><Text style={styles.offerListDifferenceText}>{difference === 0 ? "Your price" : `${difference > 0 ? "+" : "−"}${formatNaira(Math.abs(difference))}`}</Text></View> : null}
        </View> : <Text style={styles.cardSub}>The helper has responded. Price details are not available yet.</Text>}
        {proposal?.message ? <Text style={styles.offerListMessage}>“{proposal.message}”</Text> : null}
        {helperHasCountered ? <View style={styles.offerListActions}>
          <View style={{ flex: 1 }}><AppButton label="Accept" icon="checkmark" compact loading={actionBusy === offer.request_offer_id} disabled={Boolean(actionBusy) || !canAccept} onPress={() => { void accept(offer.request_offer_id); }} /></View>
          <View style={{ flex: 1 }}><AppButton label="Counter" icon="swap-horizontal-outline" variant="secondary" compact disabled={Boolean(actionBusy) || !canCounter} onPress={() => setCounterExpanded(counterExpanded === offer.request_offer_id ? null : offer.request_offer_id)} /></View>
        </View> : canAccept ? <AppButton label="Accept" icon="checkmark" compact loading={actionBusy === offer.request_offer_id} disabled={Boolean(actionBusy) || !canAccept} onPress={() => { void accept(offer.request_offer_id); }} /> : customerWaiting ? <Text style={styles.offerListWaiting}>Your counteroffer is with the helper. You can continue the conversation below.</Text> : proposalRejected ? <Text style={styles.offerListWaiting}>This offer is no longer available.</Text> : null}
        {counterExpanded === offer.request_offer_id && canCounter ? <View style={styles.counterInputArea}>
          <Text style={styles.inputLabel}>Your counteroffer (₦)</Text>
          <View style={styles.offerInputRow}><Text style={styles.offerCurrency}>₦</Text><TextInput accessibilityLabel="Counteroffer amount in naira" value={counterInputs[offer.request_offer_id] ?? ""} onChangeText={(value) => setCounterInputs((previous) => ({ ...previous, [offer.request_offer_id]: value.replace(/[^0-9.,]/g, "") }))} keyboardType="decimal-pad" placeholder="Enter amount" placeholderTextColor={C.subtle} style={styles.offerInput} /></View>
          <AppButton label="Send counteroffer" icon="send" loading={actionBusy === offer.request_offer_id} disabled={Boolean(actionBusy) || !(counterInputs[offer.request_offer_id] ?? "").trim()} onPress={() => { void sendCounter(offer.request_offer_id); }} />
        </View> : null}
        <Pressable accessibilityRole="button" onPress={() => props.onOpenChat(offer.request_offer_id)} style={styles.offerListChatAction}>
          <Ionicons name="chatbubble-ellipses-outline" size={15} color={C.primary} />
          <Text style={styles.offerListChatText}>Chat before you decide</Text>
          <Ionicons name="chevron-forward" size={14} color={C.primary} />
        </Pressable>
      </View>;
    })}
    <View style={styles.offersPaymentNote}><Ionicons name="shield-checkmark-outline" size={16} color={C.primary} /><Text style={styles.offersPaymentText}>{offers.length > 0 ? "You pay only after the work is done and you confirm it." : "No payment is taken while we find a helper."}</Text></View>
  </View>;
}

function CustomerRequestDetail(props: { request: ServiceRequest; helper?: typeof HELPERS[number]; review?: ServiceReview; supportCase?: SupportCase; remote?: boolean; negotiation?: RemotePriceNegotiation | null; negotiationLoading?: boolean; onRefreshNegotiation: () => void; onOpenChat: (requestOfferId: string) => void; onAcceptPrice: (requestOfferId: string) => Promise<void>; onCounterPrice: (requestOfferId: string, amountMinor: number) => Promise<void>; chatOfferId?: string; completionCode?: string; completionCodeExpiresAt?: string; completionCodeLoading?: boolean; onIssueCompletionCode: () => void; onRefreshStatus: () => void; onReportIssue: () => void; onBack: () => void; onDirections: () => void; onConfirm: () => void; onCancel: () => void; onReview: () => void; onSupport: () => void; onPay: () => void; onCallHelper: () => void; onSafety: () => void; onMakeRoutine: () => void }) {
  const request = props.request;
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const readableAddress = displayRequestAddress(request);
  const readableTitle = displayRequestTitle(request);
  const detailTitle = readableTitle.startsWith(serviceFor(request.serviceId).name + " · ") ? readableTitle.slice(serviceFor(request.serviceId).name.length + 3) : readableTitle;
  const canCancel = request.status === "matching" || request.status === "assigned";
  return (
    <View style={styles.flex}>
      <BackHeader title="Request details" onBack={props.onBack} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
        <View style={styles.requestHeaderSummary}>
          <ServiceIcon service={serviceFor(request.serviceId)} size={27} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.requestHeaderTitle}>{readableTitle}</Text>
            <Text style={styles.requestHeaderMeta}>{requestScheduleLabel(request)}</Text>
          </View>
          <RequestDetailStatusPill status={request.status} label={request.status === "matching" && props.negotiation?.offers.length ? `${props.negotiation.offers.length} ${props.negotiation.offers.length === 1 ? "offer" : "offers"} received` : undefined} />
        </View>
        {request.status === "matching" && !props.negotiation?.offers.length ? <MatchingPulse area={request.area} /> : request.status === "cancelled" ? <View style={styles.cancelledSummaryCard}><Text style={styles.sectionTitle}>Request cancelled</Text><Text style={styles.cardSub}>This request was cancelled before helper travel began. No further matching or job updates will happen for this request.</Text></View> : null}
        {request.status !== "cancelled" ? <View style={styles.detailCard}><CustomerRequestProgress status={request.status} /></View> : null}
        <View style={styles.requestDetailsAccordion}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: detailsExpanded }} onPress={() => setDetailsExpanded((value) => !value)} style={styles.requestDetailsAccordionToggle}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.requestDetailsAccordionTitle}>Request details</Text>
              <Text style={styles.requestDetailsAccordionSummary} numberOfLines={2}>{detailTitle} · {readableAddress}</Text>
            </View>
            <Ionicons name={detailsExpanded ? "chevron-up" : "chevron-down"} size={19} color={C.secondary} />
          </Pressable>
          {detailsExpanded ? <View style={styles.requestDetailsAccordionBody}>
            <DetailRow label="Service" value={serviceFor(request.serviceId).name} />
            <DetailRow label="Address" value={readableAddress} />
            <DetailRow label="Preferred time" value={requestScheduleLabel(request)} />
            {request.description ? <DetailRow label="Instructions" value={request.description} /> : null}
          </View> : null}
        </View>
        {request.agreedPriceMinor != null ? <View style={styles.detailCard}><Text style={styles.smallMuted}>AGREED SERVICE PRICE</Text><Text style={{ fontSize: 23, fontWeight: "800", color: C.primary }}>{formatNaira(request.agreedPriceMinor)}</Text><Text style={styles.formFootnote}>Agreed by you and the helper. No payment is due until the work is completed and you confirm it.</Text></View> : request.status === "matching" && props.remote ? <CustomerPriceNegotiationPanel negotiation={props.negotiation} loading={props.negotiationLoading} onRefresh={props.onRefreshNegotiation} onOpenChat={props.onOpenChat} onAcceptPrice={props.onAcceptPrice} onCounterPrice={props.onCounterPrice} /> : null}
        {request.helperId && request.helperName && ["assigned", "on_the_way", "in_progress", "awaiting_confirmation", "completed"].includes(request.status) ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Your assigned helper</Text>
          {props.chatOfferId ? <AppButton label="Open private chat" icon="chatbubble-ellipses-outline" variant="secondary" onPress={() => props.onOpenChat(props.chatOfferId!)} /> : null}
          <View style={styles.helperIdentity}>
            {request.helperPhotoUrl ? <Image source={{ uri: request.helperPhotoUrl }} style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: C.surfaceMuted }} /> : <Avatar initials={displayPersonInitials(request.helperName, "H")} />}
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{displayPersonName(request.helperName, "Your helper")}</Text>
              <Text style={styles.rowSub}>Approved Neighbourhood Help helper</Text>
              <Text style={styles.ratingLine}>Identity and profile photo reviewed</Text>
            </View>
            <View style={styles.verifiedMark}><Ionicons name="shield-checkmark" size={16} color={C.primary} /></View>
          </View>
          {request.helperPhone ? <AppButton label="Call helper" icon="call-outline" variant="secondary" onPress={props.onCallHelper} /> : <Text style={styles.smallMuted}>This helper has not shared a callable phone number.</Text>}
          <Pressable accessibilityRole="button" onPress={props.onSafety} style={styles.safetyShortcut}><Ionicons name="shield-checkmark-outline" size={16} color={C.primary} /><Text style={styles.safetyShortcutText}>Safety and support</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable>
        </View> : null}
        {request.paymentState === "unpaid" && request.status === "completed" ? <View style={styles.detailCard}><View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Complete your payment</Text><View style={styles.pendingBadge}><Text style={styles.pendingBadgeText}>PAYMENT DUE</Text></View></View><Text style={styles.cardSub}>The service is complete. Review the final amount and pay securely through Paystack.</Text><AppButton label="Pay for completed service" icon="card-outline" onPress={props.onPay} /></View> : null}
        {request.paymentState === "unpaid" && request.status !== "completed" && request.status !== "cancelled" && !(request.status === "matching" && props.remote) ? <View style={styles.noticeBox}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>No payment is due now. You will be asked to pay only after the helper completes the work and you confirm it.</Text></View> : null}
        {request.paymentState === "paid" ? <View style={styles.noticeBox}><Ionicons name="checkmark-circle" size={18} color={C.primary} /><Text style={styles.noticeText}>Payment confirmed for this completed service. Thank you.</Text></View> : null}
        {request.paymentState === "refund_pending" ? <View style={styles.noticeBox}><Ionicons name="alert-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>Payment received, but this request could not proceed. A refund has been queued for review.</Text></View> : null}
        {props.helper && !request.helperId ? <View style={styles.detailCard}><Text style={styles.sectionTitle}>Your helper</Text><View style={styles.helperIdentity}><Avatar initials={props.helper.initials} /><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{displayPersonName(props.helper.name, "Your helper")}</Text><Text style={styles.rowSub}>{props.helper.specialty}</Text><Text style={styles.ratingLine}>★ {props.helper.rating.toFixed(1)} · {props.helper.completedJobs} completed jobs</Text></View><View style={styles.verifiedMark}><Ionicons name="shield-checkmark" size={16} color={C.primary} /></View></View></View> : null}
        {request.helperId ? (
          <View style={styles.detailCard}>
            <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Helper location</Text><View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveBadgeText}>{request.trackingSource === "device" ? (request.locationSharingActive ? "GPS live" : "Last shared") : request.trackingSource === "simulation" ? "Preview" : "Waiting"}</Text></View></View>
            {(request.customerLocation || request.helperLocation) ? (
              <View style={styles.nativeMapWrap}>
                <MapView style={styles.nativeMap} region={trackingRegion(request.customerLocation, request.helperLocation)}>
                  {request.customerLocation ? <Marker coordinate={{ latitude: request.customerLocation.latitude, longitude: request.customerLocation.longitude }} title="Service address" description={request.address} pinColor="#20684F" /> : null}
                  {request.helperLocation ? <Marker coordinate={{ latitude: request.helperLocation.latitude, longitude: request.helperLocation.longitude }} title={request.trackingSource === "device" ? "Helper GPS location" : "Demo helper location"} description={"Updated " + formatTime(request.helperLocation.updatedAt)} pinColor="#D48B3C" /> : null}
                </MapView>
              </View>
            ) : null}
            {request.helperLocation ? <View style={styles.locationSummary}><View style={styles.locationMapIcon}><Ionicons name="navigate" size={23} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{request.trackingSource === "device" ? "Latest shared position" : "Demo route preview"}</Text><Text style={styles.rowSub}>{request.helperLocation.latitude.toFixed(5)}, {request.helperLocation.longitude.toFixed(5)}</Text><Text style={styles.smallMuted}>Updated {formatTime(request.helperLocation.updatedAt)}</Text></View></View> : <Text style={styles.cardSub}>Your helper hasn't shared a location yet.</Text>}
            <View style={styles.progressTrack}><View style={[styles.progressFill, { width: (request.trackingProgress || 0) + "%" }]} /></View>
            <Text style={styles.smallMuted}>Trip preview progress · {request.trackingProgress || 0}%</Text>
            <AppButton label="Open directions" icon="navigate-outline" variant="secondary" onPress={props.onDirections} />
            <Pressable accessibilityRole="button" onPress={props.onSafety} style={styles.safetyShortcut}><Ionicons name="shield-checkmark-outline" size={16} color={C.primary} /><Text style={styles.safetyShortcutText}>Need help or feel unsafe?</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable>
            <Text style={styles.formFootnote}>Live distance and arrival time are not yet supplied by the tracking service. The map shows only location points currently available to this request.</Text>
          </View>
        ) : null}
        {request.status === "awaiting_confirmation" ? (
          <View style={styles.codeCard}>
            <Text style={styles.codeEyebrow}>YOUR PRIVATE COMPLETION CODE</Text>
            {props.remote ? <>
              <AppButton label="Refresh request status" icon="refresh-outline" variant="secondary" compact onPress={props.onRefreshStatus} />
              {props.completionCode ? <>
              <Text style={styles.codeValue}>{props.completionCode.slice(0, 3) + " " + props.completionCode.slice(3)}</Text>
              <Text style={styles.codeHelp}>Give this code directly to your helper so they can confirm the job. It expires {props.completionCodeExpiresAt ? new Date(props.completionCodeExpiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "soon"}. Do not share it with anyone else.</Text>
            </> : <>
              <Text style={styles.cardSub}>Your helper has marked the work ready. Check the service first, then generate a code to give to the helper.</Text>
              <AppButton label="Generate completion code" icon="key-outline" loading={props.completionCodeLoading} onPress={props.onIssueCompletionCode} />
              </>}
            </> : <>
              <Text style={styles.codeValue}>{request.completionCode ? request.completionCode.slice(0, 3) + " " + request.completionCode.slice(3) : "Demo code unavailable"}</Text>
              <Text style={styles.codeHelp}>This is a local demo preview. A real customer code is generated securely by the server and verified by the helper.</Text>
            </>}
            {!props.remote && <AppButton label="Confirm demo completion" icon="checkmark-circle-outline" disabled={!customerCanConfirmCompletion(request)} onPress={props.onConfirm} />}
          </View>
        ) : null}
        {request.status === "completed" ? <View style={styles.completedServiceHero}><View style={styles.completedServiceIcon}><Ionicons name="checkmark" size={25} color="#FFFFFF" /></View><Text style={styles.completedServiceTitle}>All done!</Text><Text style={styles.completedServiceText}>Your service has been marked complete. Thank you for using Neighbourhood Help.</Text></View> : null}
        {request.status === "completed" && request.helperId ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Your feedback</Text>
          {props.review ? <><View style={styles.savedReviewStars}>{[1,2,3,4,5].map((star) => <Ionicons key={star} name={star <= props.review!.rating ? "star" : "star-outline"} size={18} color="#C58B37" />)}</View><Text style={styles.cardSub}>{props.review.comment || "No written comment added."}</Text><Text style={styles.smallMuted}>Saved {new Date(props.review.submittedAt).toLocaleDateString()}</Text></> : <Text style={styles.cardSub}>How did the service go? Leave a rating and a note about your experience.</Text>}
          <AppButton label={props.review ? "Edit your review" : "Rate this service"} icon="star-outline" variant="secondary" onPress={props.onReview} />
          <AppButton label="Make it a routine" icon="repeat-outline" onPress={props.onMakeRoutine} />
        </View> : null}
        <View style={styles.requestQuietActions}>
          <Pressable accessibilityRole="button" onPress={props.onSupport} style={styles.requestQuietAction}>
            <Ionicons name="chatbubble-ellipses-outline" size={16} color={C.primary} />
            <Text style={styles.requestQuietActionText}>Contact support</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={props.onReportIssue} style={styles.requestQuietAction}>
            <Ionicons name="flag-outline" size={15} color={C.danger} />
            <Text style={styles.requestQuietDangerText}>{props.supportCase ? "View report" : "Report a problem"}</Text>
          </Pressable>
        </View>
        {canCancel ? <Pressable accessibilityRole="button" onPress={props.onCancel} style={styles.requestCancelLink}>
          <Text style={styles.requestQuietDangerText}>Cancel request</Text>
        </Pressable> : null}
      </ScrollView>
    </View>
  );
}

function HelperJobDetail(props: { request: ServiceRequest; helper: typeof HELPERS[number]; onBack: () => void; onAccept: () => void; onDecline: () => void; onAdvance: () => void; onShareLocation: () => void; onStopLocation: () => void; onMoveDemo: () => void; onDirections: () => void; onSupport: () => void }) {
  const request = props.request;
  const offered = request.status === "matching";
  const assignedToMe = request.helperId === props.helper.id;
  const canAdvance = ["assigned", "on_the_way", "in_progress"].includes(request.status) && assignedToMe;
  const buttonLabel = request.status === "assigned" ? "Start heading out" : request.status === "on_the_way" ? "Mark work started" : "Mark work completed";
  return (
    <View style={styles.flex}>
      <BackHeader title={offered ? "Request offer" : "Job details"} onBack={props.onBack} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
        <View style={styles.detailIntro}><ServiceIcon service={serviceFor(request.serviceId)} size={25} /><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{displayRequestTitle(request)}</Text><Text style={styles.smallMuted}>{request.id} · {request.requestedOn}</Text></View><StatusPill status={request.status} /></View>
        <View style={styles.detailCard}><Text style={styles.sectionTitle}>{offered ? "Request information" : "Customer request"}</Text><DetailRow label="Service" value={serviceFor(request.serviceId).name} /><DetailRow label="Area" value={request.area} /><DetailRow label="Address" value={request.address} /><DetailRow label="Preferred time" value={request.preferredWindow} /><DetailRow label="Instructions" value={request.description} /></View>
        {offered ? (
          <View style={styles.noticeBox}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>This request matches your approved service, coverage area and availability. The first valid acceptance gets the assignment.</Text></View>
        ) : (
          <>
            <View style={styles.detailCard}><Text style={styles.sectionTitle}>Job progress</Text><ProgressSteps status={request.status} /></View>
            <View style={styles.detailCard}>
              <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Your location</Text><View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveBadgeText}>{request.trackingSource === "device" ? (request.locationSharingActive ? "GPS live" : "Last shared") : request.trackingSource === "simulation" ? "Demo" : "Not shared"}</Text></View></View>
              {(request.customerLocation || request.helperLocation) ? (
                <View style={styles.nativeMapWrap}>
                  <MapView style={styles.nativeMap} region={trackingRegion(request.customerLocation, request.helperLocation)}>
                    {request.customerLocation ? <Marker coordinate={{ latitude: request.customerLocation.latitude, longitude: request.customerLocation.longitude }} title="Customer destination" description={request.address} pinColor="#20684F" /> : null}
                    {request.helperLocation ? <Marker coordinate={{ latitude: request.helperLocation.latitude, longitude: request.helperLocation.longitude }} title="Your shared location" description={request.trackingSource === "device" ? "Device GPS" : "Simulated preview"} pinColor="#D48B3C" /> : null}
                  </MapView>
                </View>
              ) : null}
              {request.helperLocation ? <Text style={styles.rowSub}>Last position: {request.helperLocation.latitude.toFixed(5)}, {request.helperLocation.longitude.toFixed(5)}</Text> : <Text style={styles.cardSub}>Share your position so the customer can follow your progress.</Text>}
              <Text style={styles.smallMuted}>Updated {formatTime(request.helperLocation?.updatedAt)}</Text>
              <AppButton label={request.locationSharingActive ? "Stop sharing location" : "Share my current GPS"} icon={request.locationSharingActive ? "location-outline" : "navigate-outline"} variant={request.locationSharingActive ? "danger" : "secondary"} onPress={request.locationSharingActive ? props.onStopLocation : props.onShareLocation} />
              <AppButton label="Move along demo route" icon="trail-sign-outline" variant="quiet" disabled={request.locationSharingActive} onPress={props.onMoveDemo} />
              <AppButton label="Open customer address" icon="map-outline" variant="quiet" onPress={props.onDirections} />
            </View>
            <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>The one-time completion code belongs to the customer. It is not visible in your workspace.</Text></View>
          </>
        )}
        {offered ? <View style={styles.actionRow}><View style={{ flex: 1 }}><AppButton label="Decline" variant="secondary" onPress={props.onDecline} /></View><View style={{ flex: 1 }}><AppButton label="Accept request" onPress={props.onAccept} /></View></View> : canAdvance ? <AppButton label={buttonLabel} icon="arrow-forward" onPress={props.onAdvance} /> : request.status === "awaiting_confirmation" ? <Text style={styles.smallMuted}>Waiting for the customer to confirm completion.</Text> : <Text style={styles.smallMuted}>This job is no longer active.</Text>}
        {!offered && assignedToMe ? <AppButton label="Contact support about this job" icon="chatbubble-ellipses-outline" variant="secondary" onPress={props.onSupport} /> : null}
      </ScrollView>
    </View>
  );
}



function IssueReportScreen({ request, existingCase, onBack, onSave }: {
  request: ServiceRequest;
  existingCase?: SupportCase;
  onBack: () => void;
  onSave: (category: string, description: string) => void;
}) {
  const [category, setCategory] = useState(existingCase?.category ?? "Service quality");
  const [description, setDescription] = useState(existingCase?.description ?? "");
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  useEffect(() => {
    setCategory(existingCase?.category ?? "Service quality");
    setDescription(existingCase?.description ?? "");
    setSaving(false);
    saveLock.current = false;
  }, [request.id, existingCase?.id, existingCase?.category, existingCase?.description]);
  const categories = ["Service quality", "Helper conduct", "Safety concern", "Missing item", "Schedule problem", "Other"];
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Report an issue" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.subPageContent}>
      <View style={styles.issueRequestSummary}><Text style={styles.smallMuted}>ABOUT REQUEST</Text><Text style={styles.rowTitle}>{displayRequestTitle(request)}</Text><Text style={styles.rowSub}>{request.id} · {request.address}</Text></View>
      <Text style={styles.formTitle}>{existingCase ? "Update your report." : "What happened?"}</Text>
      <Text style={styles.formSubtitle}>Choose the closest category, then explain the issue. Do not include passwords or private payment details.</Text>
      <Text style={styles.inputLabel}>Issue type</Text>
      <View style={styles.issueCategoryList}>{categories.map((item) => {
        const selected = category === item;
        return <Pressable accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={item} key={item} onPress={() => setCategory(item)} style={[styles.issueCategory, selected && styles.issueCategoryActive]}>
          <Text style={[styles.issueCategoryText, selected && styles.issueCategoryTextActive]}>{item}</Text>
          <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={18} color={selected ? C.primary : C.subtle} />
        </Pressable>;
      })}</View>
      <Text style={styles.inputLabel}>Tell us what happened</Text>
      <TextInput accessibilityLabel="Describe the issue" value={description} onChangeText={setDescription} style={[styles.textInput, styles.reviewComment]} multiline textAlignVertical="top" maxLength={1000} placeholder="Describe the issue and what outcome would help..." placeholderTextColor={C.subtle} />
      <Text style={styles.reviewCounter}>{description.length}/1000</Text>
      {category === "Safety concern" ? <View style={styles.safetyWarning}><Ionicons name="alert-circle-outline" size={19} color={C.amber} /><Text style={styles.safetyWarningText}>For immediate danger, contact local emergency services first. This preview does not provide live emergency dispatch or urgent response.</Text></View> : null}
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>This report is saved to this device only. It is not sent to customer support in this preview.</Text></View>
      <AppButton label={saving ? "Saving report…" : existingCase ? "Save report changes" : "Save issue report"} icon="flag-outline" disabled={saving} loading={saving} onPress={() => {
        if (saveLock.current) return;
        if (description.trim().length < 10) { Alert.alert("Add a little more detail", "Please describe the issue in at least 10 characters."); return; }
        saveLock.current = true;
        setSaving(true);
        onSave(category, description);
      }} />
    </ScrollView>
  </KeyboardAvoidingView>;
}

function CustomerReviewScreen({ request, helper, existingReview, onBack, onSave, liveAccount = false }: {
  request: ServiceRequest;
  helper?: typeof HELPERS[number];
  existingReview?: ServiceReview;
  onBack: () => void;
  onSave: (rating: number, comment: string) => void;
  liveAccount?: boolean;
}) {
  const [rating, setRating] = useState(existingReview?.rating ?? 5);
  const [comment, setComment] = useState(existingReview?.comment ?? "");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  useEffect(() => {
    setRating(existingReview?.rating ?? 5);
    setComment(existingReview?.comment ?? "");
    setSelectedTags([]);
    setSaving(false);
    saveLock.current = false;
  }, [request.id, existingReview?.id, existingReview?.rating, existingReview?.comment]);
  const labels = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Rate your service" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.subPageContent}>
      <View style={styles.reviewHero}>
        <View style={styles.reviewAvatar}><Ionicons name="person" size={25} color={C.primary} /></View>
        <Text style={styles.reviewHeadline}>How was your experience?</Text>
        <Text style={styles.reviewSub}>{helper?.name ?? "Your helper"} · {serviceFor(request.serviceId).shortName}</Text>
      </View>
      <Text style={styles.inputLabel}>Your rating</Text>
      <View style={styles.ratingPicker}>{[1,2,3,4,5].map((star) => <Pressable key={star} accessibilityRole="radio" accessibilityState={{ selected: rating === star }} accessibilityLabel={star + " star"} onPress={() => setRating(star)} style={styles.ratingStarButton}><Ionicons name={star <= rating ? "star" : "star-outline"} size={35} color="#C58B37" /></Pressable>)}</View>
      <Text style={styles.ratingLabel}>{labels[rating]}</Text>
      <Text style={styles.inputLabel}>What stood out? (optional)</Text>
      <View style={styles.reviewTagsWrap}>{["On time", "Friendly", "Great work", "Careful", "Good communication"].map((tag) => <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selectedTags.includes(tag) }} key={tag} onPress={() => setSelectedTags((previous) => previous.includes(tag) ? previous.filter((item) => item !== tag) : [...previous, tag])} style={[styles.reviewTagChip, selectedTags.includes(tag) && styles.reviewTagChipActive]}><Text style={[styles.reviewTagText, selectedTags.includes(tag) && styles.reviewTagTextActive]}>{tag}</Text></Pressable>)}</View>
      <Text style={styles.inputLabel}>Tell us a little more (optional)</Text>
      <TextInput accessibilityLabel="Review comment" value={comment} onChangeText={setComment} style={[styles.textInput, styles.reviewComment]} multiline textAlignVertical="top" maxLength={500} placeholder="What went well? Is there anything we should improve?" placeholderTextColor={C.subtle} />
      <Text style={styles.reviewCounter}>{comment.length}/500</Text>
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>{liveAccount ? "Your review is submitted to Neighbourhood Help for moderation before it appears publicly." : "This review is saved only in the local preview. Sign in to submit a live review."}</Text></View>
      <AppButton label={saving ? "Saving review…" : existingReview ? "Save review changes" : "Submit review"} icon="checkmark" disabled={saving} loading={saving} onPress={() => { if (saveLock.current) return; saveLock.current = true; setSaving(true); const value = [selectedTags.join(", "), comment.trim()].filter(Boolean).join(". "); onSave(rating, value); }} />
    </ScrollView>
  </KeyboardAvoidingView>;
}

function NotificationsScreen(props: {
  onBack: () => void;
  onPreferences: () => void;
  onOpenRequest: (request: ServiceRequest) => void;
  requests: ServiceRequest[];
  routines: Routine[];
  preferences: NotificationPreferences;
  remoteNotifications: RemoteNotification[];
  loadingRemote: boolean;
  onOpenRemote: (notification: RemoteNotification) => void;
  onMarkAllRead: () => void;
}) {
  const requestItems = props.preferences.requestUpdates
    ? props.requests.filter((request) => !["completed", "cancelled"].includes(request.status)).slice(0, 5)
    : [];
  const routineItems = props.preferences.routineReminders
    ? props.routines.filter((routine) => routine.active).slice(0, 4)
    : [];
  const unreadCount = props.remoteNotifications.filter((notification) => !notification.read_at).length;
  const requestTitle = (status: RequestStatus) => {
    if (status === "matching") return "Looking for a helper";
    if (status === "assigned") return "A helper has been assigned";
    if (status === "on_the_way") return "Your helper is on the way";
    if (status === "in_progress") return "Your service is in progress";
    return "Your service is ready to confirm";
  };
  const liveTitle = (kind: string) => {
    const titles: Record<string, string> = {
      "request.created": "Your service request was received",
      "request.offers_created": "New service offers are available",
      "request.assigned": "A helper has been assigned",
      "request.status_updated": "Your service status changed",
      "request.cancelled": "A service request was cancelled",
      "request.completed": "Your service is completed",
      "request.offer_declined": "A helper declined this request",
      "helper_application.submitted": "Helper application submitted",
      "helper_application.decision_recorded": "Helper application decision recorded",
      "helper_evidence.scan_completed": "Verification document security scan completed",
      "helper_evidence.reviewed": "Verification document reviewed",
      "helper.availability_changed": "Helper availability updated",
    };
    return titles[kind] ?? kind.replaceAll(".", " ").replaceAll("_", " ");
  };
  const liveDetail = (notification: RemoteNotification) => {
    const aggregateType = notification.payload_reference?.aggregateType;
    return aggregateType === "service_request" ? "Service request update"
      : aggregateType === "helper_application" ? "Helper application update"
      : aggregateType === "helper_evidence" ? "Verification update" : "Account activity";
  };
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const todayNotifications = props.remoteNotifications.filter((notification) => new Date(notification.created_at).getTime() >= startOfToday.getTime());
  const earlierNotifications = props.remoteNotifications.filter((notification) => new Date(notification.created_at).getTime() < startOfToday.getTime());
  return <View style={styles.flex}>
    <BackHeader title="Notifications" onBack={props.onBack} />
    <ScrollView contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formSubtitle}>Live account updates from Supabase, alongside local reminders and preview activity.</Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <Text style={styles.sectionTitle}>Account notifications {unreadCount ? `· ${unreadCount} unread` : ""}</Text>
        {unreadCount ? <AppButton label="Mark all read" compact variant="secondary" onPress={props.onMarkAllRead} /> : null}
      </View>
      {todayNotifications.length ? <><Text style={styles.notificationGroupHeading}>Today</Text>{todayNotifications.map((notification) => (
        <Pressable accessibilityRole="button" key={notification.id} onPress={() => props.onOpenRemote(notification)} style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed, !notification.read_at && styles.notificationUnread]}>
          <View style={styles.notificationIcon}><Ionicons name={notification.kind.includes("offer") ? "briefcase-outline" : notification.kind.includes("application") || notification.kind.includes("evidence") ? "shield-checkmark-outline" : notification.kind.includes("completed") ? "checkmark-circle-outline" : "notifications-outline"} size={21} color={C.primary} /></View>
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{liveTitle(notification.kind)}</Text><Text style={styles.rowSub}>{liveDetail(notification)}</Text><Text style={styles.smallMuted}>{new Date(notification.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text></View>
          {!notification.read_at ? <View style={styles.notificationUnreadDot} /> : null}
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </Pressable>
      ))}</> : null}
      {earlierNotifications.length ? <><Text style={styles.notificationGroupHeading}>Earlier</Text>{earlierNotifications.map((notification) => (
        <Pressable accessibilityRole="button" key={notification.id} onPress={() => props.onOpenRemote(notification)} style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed, !notification.read_at && styles.notificationUnread]}>
          <View style={styles.notificationIcon}><Ionicons name={notification.kind.includes("offer") ? "briefcase-outline" : notification.kind.includes("application") || notification.kind.includes("evidence") ? "shield-checkmark-outline" : notification.kind.includes("completed") ? "checkmark-circle-outline" : "notifications-outline"} size={21} color={C.primary} /></View>
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{liveTitle(notification.kind)}</Text><Text style={styles.rowSub}>{liveDetail(notification)}</Text><Text style={styles.smallMuted}>{new Date(notification.created_at).toLocaleDateString([], { day: "numeric", month: "short" })} · {new Date(notification.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text></View>
          {!notification.read_at ? <View style={styles.notificationUnreadDot} /> : null}
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </Pressable>
      ))}</> : null}
      {props.loadingRemote && !props.remoteNotifications.length ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your notifications…</Text></View> : null}
      {!props.loadingRemote && !props.remoteNotifications.length ? <Text style={styles.smallMuted}>No live account notifications yet.</Text> : null}
      <View style={{ height: 1, backgroundColor: C.line, marginVertical: 16 }} />
      <Text style={styles.sectionTitle}>Request reminders and previews</Text>
      {requestItems.map((request) => (
        <Pressable accessibilityRole="button" key={request.id} onPress={() => props.onOpenRequest(request)} style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed]}>
          <View style={styles.notificationIcon}><Ionicons name={request.status === "matching" ? "search-outline" : request.status === "assigned" ? "person-add-outline" : request.status === "on_the_way" ? "bicycle-outline" : request.status === "in_progress" ? "construct-outline" : "checkmark-circle-outline"} size={21} color={C.primary} /></View>
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{requestTitle(request.status)}</Text><Text style={styles.rowSub}>{displayRequestTitle(request)} · {request.area}</Text><Text style={styles.smallMuted}>{request.requestedOn} · Preview</Text></View>
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </Pressable>
      ))}
      {routineItems.map((routine) => (
        <View key={routine.id} style={styles.notificationRow}>
          <View style={styles.notificationIcon}><Ionicons name="repeat-outline" size={21} color={C.primary} /></View>
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{routine.title}</Text><Text style={styles.rowSub}>{routine.frequency} · Next: {routine.nextDate}</Text><Text style={styles.smallMuted}>Routine reminder preview</Text></View>
        </View>
      ))}
      {!requestItems.length && !routineItems.length && !props.remoteNotifications.length ? <EmptyState icon="notifications-off-outline" title="You're all caught up" detail="There are no in-app updates to show with your current notification preferences." /> : null}
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>Live in-app notifications are now stored and delivered through Realtime. Push, SMS and email delivery still require external providers.</Text></View>
      <AppButton label="Manage preferences" icon="options-outline" variant="secondary" onPress={props.onPreferences} />
    </ScrollView>
  </View>;
}

function HelperInboxScreen({ messages, onBack, onSend }: {
  messages: HelperSupportMessage[];
  onBack: () => void;
  onSend: (message: string) => void;
}) {
  return <View style={styles.flex}>
    <BackHeader title="Support inbox" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.supportHeader}>
        <View style={styles.supportAvatar}><Ionicons name="chatbubbles-outline" size={22} color="#FFFFFF" /></View>
        <View style={{ flex: 1 }}><Text style={styles.cardTitle}>Helper support</Text><Text style={styles.rowSub}>Your helper-only demo conversation</Text></View>
      </View>
      {messages.length ? messages.map((message) => <View key={message.id} style={[styles.messageBubble, message.author === "helper" ? styles.messageCustomer : styles.messageSupport]}>
        <Text style={[styles.messageText, message.author === "helper" && styles.messageTextCustomer]}>{message.text}</Text>
        <Text style={[styles.messageTime, message.author === "helper" && styles.messageTimeCustomer]}>{message.time}</Text>
      </View>) : <EmptyState icon="chatbubble-ellipses-outline" title="No messages yet" detail="Messages you send to helper support will appear here." />}
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>This is a separate local helper conversation. It is not shared with the customer and no live support agent receives it.</Text></View>
      <SupportComposer onSend={onSend} />
    </ScrollView>
  </View>;
}

function HelperNotificationsScreen({ onBack, onOpenRequest, offers, requests, helperName }: {
  onBack: () => void;
  onOpenRequest: (request: ServiceRequest) => void;
  offers: ServiceRequest[];
  requests: ServiceRequest[];
  helperName: string;
}) {
  const activeJobs = requests.filter((request) => !["completed", "cancelled"].includes(request.status));
  return <View style={styles.flex}>
    <BackHeader title="Notifications" onBack={onBack} />
    <ScrollView contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formSubtitle}>Hello {helperName.split(" ")[0]}. This activity list is based on matching demo requests and your own assigned jobs.</Text>
      <SectionHeading title="New matching offers" />
      {offers.length ? offers.map((request) => <Pressable accessibilityRole="button" key={request.id} onPress={() => onOpenRequest(request)} style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed]}>
        <View style={styles.notificationIcon}><Ionicons name="briefcase-outline" size={20} color={C.primary} /></View>
        <View style={{ flex: 1 }}><Text style={styles.rowTitle}>A request matches your profile</Text><Text style={styles.rowSub}>{displayRequestTitle(request)} · {request.area}</Text><Text style={styles.smallMuted}>{request.preferredWindow}</Text></View>
        <Ionicons name="chevron-forward" size={16} color={C.subtle} />
      </Pressable>) : <Text style={styles.notificationEmpty}>No new matching offers at the moment.</Text>}
      <SectionHeading title="Your active jobs" />
      {activeJobs.length ? activeJobs.map((request) => <Pressable accessibilityRole="button" key={request.id} onPress={() => onOpenRequest(request)} style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed]}>
        <View style={styles.notificationIcon}><Ionicons name="construct-outline" size={20} color={C.primary} /></View>
        <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{displayRequestTitle(request)}</Text><Text style={styles.rowSub}>{request.id} · {statusLabel(request.status)}</Text><Text style={styles.smallMuted}>{request.address}</Text></View>
        <Ionicons name="chevron-forward" size={16} color={C.subtle} />
      </Pressable>) : <Text style={styles.notificationEmpty}>Accepted jobs and status updates will appear here.</Text>}
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>This is local in-app activity. Push notifications and remote offer delivery are not connected in this preview.</Text></View>
    </ScrollView>
  </View>;
}

function AddressesScreen(props: { addresses: string[]; onBack: () => void; onAdd: (address: string) => void; onUpdate: (oldAddress: string, nextAddress: string) => void; onSetDefault: (address: string) => void; onRemove: (address: string) => void }) {
  const [address, setAddress] = useState("");
  const [editingAddress, setEditingAddress] = useState<string | null>(null);
  const [locationArea, setLocationArea] = useState("");
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationDenied, setLocationDenied] = useState(false);
  const useCurrentLocation = async () => {
    if (locating) return;
    setLocating(true);
    setLocationDenied(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") { setLocationDenied(true); return; }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const nextPoint = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setPoint(nextPoint);
      const results = await Location.reverseGeocodeAsync(nextPoint);
      const first = results[0];
      if (first) {
        const neighbourhood = first.district || first.subregion || first.name || first.city || first.region || "Current location";
        const city = first.city || first.region || "";
        const area = city && city.toLowerCase() !== neighbourhood.toLowerCase() ? neighbourhood + ", " + city : neighbourhood;
        const street = [first.name, first.street, first.district, first.city, first.region].filter((value,index,all): value is string => Boolean(value) && all.indexOf(value) === index).join(", ");
        setLocationArea(area);
        setAddress(street || area);
      } else setLocationArea("Current location");
    } catch {
      setLocationDenied(true);
      Alert.alert("Location unavailable", "Turn on Location on your phone and try again, or enter the address manually.");
    } finally { setLocating(false); }
  };
  const saveAddress = () => {
    const value = address.trim().replace(/\s+/g, " ");
    if (value.length < 6) { Alert.alert("Add a fuller address", "Include a house or building number, street and neighbourhood or a nearby landmark."); return; }
    if (props.addresses.some((item) => item !== editingAddress && item.toLowerCase() === value.toLowerCase())) { Alert.alert("Address already saved", "This address is already in your saved locations."); return; }
    if (editingAddress) props.onUpdate(editingAddress, value);
    else props.onAdd(value);
    setEditingAddress(null);
    setAddress(""); setLocationArea(""); setPoint(null);
  };
  return <View style={styles.flex}>
    <BackHeader title="Saved addresses" onBack={props.onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formTitle}>Your places</Text>
      <Text style={styles.formSubtitle}>Save the places where you regularly need help. Add a landmark or gate detail so your helper can find you.</Text>
      <View style={styles.addressPrivacyNote}><Ionicons name="shield-checkmark-outline" size={17} color={C.primary} /><Text style={styles.noticeText}>Your full address is shared with a helper only after they accept your request.</Text></View>
      <SectionHeading title="Saved locations" />
      {props.addresses.length ? props.addresses.map((item,index) => <View key={item} style={styles.savedAddressCard}>
        <View style={styles.savedAddressIcon}><Ionicons name={index === 0 ? "home-outline" : index === 1 ? "briefcase-outline" : "location"} size={19} color={C.primary} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.savedAddressLabel}>{index === 0 ? "Home · Default" : index === 1 ? "Work" : `Saved location ${index + 1}`}</Text>
          <Text style={styles.savedAddressValue}>{item}</Text>
          <View style={styles.savedAddressActions}>
            <Pressable accessibilityRole="button" onPress={() => { setEditingAddress(item); setAddress(item); setLocationArea(""); setPoint(null); }} style={styles.savedAddressAction}>
              <Ionicons name="create-outline" size={13} color={C.primary} /><Text style={styles.savedAddressActionText}>Edit</Text>
            </Pressable>
            {index > 0 ? <Pressable accessibilityRole="button" onPress={() => props.onSetDefault(item)} style={styles.savedAddressAction}>
              <Ionicons name="star-outline" size={13} color={C.primary} /><Text style={styles.savedAddressActionText}>Set as default</Text>
            </Pressable> : null}
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={"Remove address " + item} onPress={() => Alert.alert("Remove saved address?", item, [{ text: "Keep", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => { if (editingAddress === item) { setEditingAddress(null); setAddress(""); } props.onRemove(item); } }])} hitSlop={8} style={styles.savedAddressRemove}><Ionicons name="trash-outline" size={17} color={C.danger} /></Pressable>
      </View>) : <View style={styles.addressEmptyCard}><Ionicons name="map-outline" size={24} color={C.primary} /><Text style={styles.cardTitle}>No saved locations yet</Text><Text style={styles.cardSub}>Add your home, workplace or another address to use it faster next time.</Text></View>}
      <SectionHeading title={editingAddress ? "Edit saved location" : "Add a new location"} />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: locating }} disabled={locating} onPress={useCurrentLocation} style={styles.currentLocationAction}><View style={styles.currentLocationIcon}><Ionicons name="locate-outline" size={20} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={styles.currentLocationTitle}>{locating ? "Finding your location…" : point ? "Current location detected" : "Use my current location"}</Text><Text style={styles.currentLocationSub}>{locationArea || "Use GPS to fill your street and neighbourhood"}</Text></View><Ionicons name="chevron-forward" size={16} color={C.subtle} /></Pressable>
      {locationDenied ? <AppButton label="Open phone location settings" icon="settings-outline" variant="secondary" onPress={() => { void Linking.openSettings().catch(() => Alert.alert("Settings", "Open Settings → Apps → Neighbourhood Help → Permissions → Location.")); }} /> : null}
      {point ? <View style={styles.addressMapWrap}><MapView style={styles.addressMap} region={{ ...point, latitudeDelta: 0.006, longitudeDelta: 0.006 }} scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}><Marker coordinate={point} title="Your current location" description={locationArea} pinColor={C.primary} /></MapView><View style={styles.addressMapCaption}><Ionicons name="checkmark-circle" size={15} color={C.primary} /><Text style={styles.addressMapCaptionText}>{locationArea || "GPS location detected"}</Text></View></View> : null}
      <Text style={styles.inputLabel}>House, flat, street or landmark</Text>
      <TextInput accessibilityLabel="New saved address" value={address} onChangeText={setAddress} autoCapitalize="words" style={styles.textInput} placeholder="e.g. Flat 4, 14 Borno Way, Alagomeji" placeholderTextColor={C.subtle} />
      <Text style={styles.addressHelperNote}>Include your building number and a nearby landmark or gate instruction.</Text>
      <AppButton label={editingAddress ? "Save changes" : "Save address"} icon={editingAddress ? "checkmark" : "add"} disabled={!address.trim() || locating} onPress={saveAddress} />
      {editingAddress ? <AppButton label="Cancel editing" variant="quiet" onPress={() => { setEditingAddress(null); setAddress(""); setLocationArea(""); setPoint(null); }} /> : null}
    </ScrollView>
  </View>;
}

function ProfileEditScreen(props: { name: string; email: string; phone: string; onBack: () => void; onSave: (name: string, email: string, phone: string) => void }) {
  const [name, setName] = useState(props.name);
  const [email, setEmail] = useState(props.email);
  const [phone, setPhone] = useState(props.phone);
  useEffect(() => {
    setName(props.name);
    setEmail(props.email);
    setPhone(props.phone);
  }, [props.name, props.email, props.phone]);
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><BackHeader title="Edit profile" onBack={props.onBack} /><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.subPageContent}>
    <Text style={styles.inputLabel}>Full name</Text><TextInput accessibilityLabel="Full name" value={name} onChangeText={setName} autoCapitalize="words" style={styles.textInput} placeholder="Your name" placeholderTextColor={C.subtle} />
    <Text style={styles.inputLabel}>Email address</Text><TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={styles.textInput} placeholder="you@example.com" placeholderTextColor={C.subtle} />
    <Text style={styles.inputLabel}>Phone number (optional)</Text><TextInput accessibilityLabel="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" style={styles.textInput} placeholder="+234 801 234 5678" placeholderTextColor={C.subtle} />
    <AppButton label="Save changes" onPress={() => { const emailValue = email.trim(); const validEmail = /^[A-Z0-9._%+-]+@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?[.])+[A-Z]{2,}$/i.test(emailValue); const phoneValue = phone.trim(); const phoneDigits = phoneValue.split("").filter((character) => character >= "0" && character <= "9").length; const validPhone = !phoneValue || (/^[+]?[0-9][0-9 ()-]*$/.test(phoneValue) && phoneDigits >= 7 && phoneDigits <= 15); if (!name.trim() || !validEmail) { Alert.alert("Check your details", "Enter your full name and a valid email address."); return; } if (!validPhone) { Alert.alert("Check your phone number", "Enter a phone number with 7–15 digits, such as +234 801 234 5678, or leave it blank."); return; } props.onSave(name.trim(), emailValue.toLowerCase(), phoneValue); }} />
    <Text style={styles.formFootnote}>Profile changes are saved on this device in the demo.</Text>
  </ScrollView></KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenTransition: { flex: 1 },
  app: { flex: 1, backgroundColor: C.background },
  loadingStage: { flex: 1, alignItems: "center", justifyContent: "center", gap: 9 },
  loadingMark: { width: 54, height: 54, borderRadius: 19, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  loadingTitle: { color: C.ink, fontSize: 18, fontWeight: "800" },
  loadingSubtitle: { color: C.secondary, fontSize: 11 },
  scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 30 },
  subPageContent: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36 },
  homeTopRow: { flexDirection: "row", alignItems: "center", marginBottom: 18 },
  eyebrow: { color: C.primary, fontSize: 10, letterSpacing: 1.5, fontWeight: "800", marginBottom: 7 },
  homeTitle: { color: C.ink, fontSize: 23, lineHeight: 29, fontWeight: "700", letterSpacing: -0.5 },
  homeSub: { color: C.secondary, fontSize: 13, marginTop: 4 },
  locationLine: { flexDirection: "row", alignItems: "center", marginTop: 7, gap: 5 },
  locationText: { color: C.secondary, fontSize: 12, fontWeight: "600" },
  homeActions: { flexDirection: "row", alignItems: "center", gap: 9 },
  iconButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line },
  avatar: { width: 43, height: 43, borderRadius: 16, backgroundColor: "#DDEBE2", justifyContent: "center", alignItems: "center" },
  avatarText: { color: C.primaryDark, fontSize: 14, fontWeight: "800" },
  heroCard: { backgroundColor: C.primaryDark, borderRadius: 23, padding: 19, overflow: "hidden", marginBottom: 25, position: "relative" },
  heroBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  heroBadgeText: { color: "#DDEFE5", fontSize: 9, letterSpacing: 1.2, fontWeight: "800" },
  heroTitle: { color: "#FFFFFF", fontSize: 21, lineHeight: 27, fontWeight: "700", maxWidth: "85%" },
  heroDescription: { color: "#D6E6DC", fontSize: 13, lineHeight: 19, maxWidth: "85%", marginTop: 7, marginBottom: 15 },
  heroDecoration: { position: "absolute", right: 12, bottom: 23, transform: [{ rotate: "-12deg" }] },
  button: { minHeight: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8 },
  buttonPrimary: { backgroundColor: C.primary },
  buttonSecondary: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  buttonQuiet: { backgroundColor: C.surfaceMuted },
  buttonDanger: { backgroundColor: C.dangerSoft },
  buttonDisabled: { opacity: 0.45 },
  buttonCompact: { minHeight: 48, borderRadius: 24, paddingHorizontal: 14, marginTop: 0 },
  buttonText: { color: C.ink, fontSize: 14, fontWeight: "700" },
  buttonTextPrimary: { color: "#FFFFFF" },
  buttonTextDanger: { color: C.danger },
  buttonTextCompact: { fontSize: 12 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 21, marginBottom: 12 },
  sectionTitle: { color: C.ink, fontSize: 15, fontWeight: "700" },
  sectionAction: { color: C.primary, fontSize: 12, fontWeight: "700" },
  quantityRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line, marginBottom: 12 },
  quantityStepper: { flexDirection: "row", alignItems: "center", gap: 12 },
  quantityButton: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  quantityButtonActive: { borderColor: C.primary, backgroundColor: C.primary },
  quantityValue: { color: C.ink, fontSize: 14, fontWeight: "800", minWidth: 18, textAlign: "center" },
  swapOptionRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginBottom: 12 },
  toggleTrack: { width: 40, height: 23, borderRadius: 12, backgroundColor: C.line, padding: 3, justifyContent: "center" },
  toggleTrackActive: { backgroundColor: C.primary },
  toggleThumb: { width: 17, height: 17, borderRadius: 9, backgroundColor: "#FFFFFF" },
  toggleThumbActive: { alignSelf: "flex-end" },
  priceEstimateRow: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 15, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginTop: 14, marginBottom: 8 },
  priceEstimateLabel: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  priceEstimateValue: { color: C.ink, fontSize: 16, fontWeight: "800", marginTop: 3 },
  priceEstimateNote: { color: C.primary, fontSize: 10, fontWeight: "700" },
  requestStepTrack: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 9 },
  requestStepBar: { flex: 1, height: 4, borderRadius: 3, backgroundColor: C.line },
  requestStepDone: { backgroundColor: C.primary },
  requestStepEyebrow: { color: C.primary, fontSize: 11, fontWeight: "800", letterSpacing: 1, marginBottom: 8 },
  guidedServicesGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10, marginTop: 8, marginBottom: 12 },
  guidedServiceOption: { width: "48.5%", minHeight: 66, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 15, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  guidedServiceOptionSelected: { borderColor: C.primary, backgroundColor: C.primarySoft, borderWidth: 1.5 },
  guidedServiceName: { flex: 1, color: C.ink, fontSize: 12, fontWeight: "700" },
  selectedServiceSummary: { flexDirection: "row", alignItems: "center", gap: 11, padding: 12, borderRadius: 15, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 10 },
  quickOptionWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2, marginBottom: 14 },
  quickOptionChip: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  quickOptionChipSelected: { borderColor: C.primary, backgroundColor: C.primary },
  quickOptionText: { color: C.secondary, fontSize: 11, fontWeight: "600" },
  quickOptionTextSelected: { color: "#FFFFFF", fontWeight: "800" },
  formSectionDivider: { height: 1, backgroundColor: C.line, marginVertical: 16 },
  priceTrustNote: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, backgroundColor: C.primarySoft, borderRadius: 14, marginTop: 10, marginBottom: 10 },
  reviewPriceLabel: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  catalogueSearch: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 12 },
  catalogueSearchInput: { flex: 1, minHeight: 48, color: C.ink, fontSize: 13, paddingVertical: 8 },
  catalogueCategories: { flexDirection: "row", gap: 8, marginBottom: 16 },
  catalogueCategory: { minHeight: 48, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
  catalogueCategoryActive: { backgroundColor: C.primary, borderColor: C.primary },
  catalogueCategoryText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  catalogueCategoryTextActive: { color: "#FFFFFF" },
  catalogueGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8 },
  catalogueCard: { width: "48.5%", minHeight: 84, padding: 9, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, justifyContent: "space-between" },
  catalogueCardTop: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  catalogueCardCopy: { flex: 1, minWidth: 0 },
  catalogueCardName: { color: C.ink, fontSize: 12, fontWeight: "800" },
  catalogueCardDescription: { color: C.secondary, fontSize: 11, lineHeight: 14, marginTop: 2 },
  catalogueCardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, marginTop: 7 },
  catalogueModeBadge: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 999 },
  catalogueModeOffer: { backgroundColor: C.primarySoft },
  catalogueModeQuote: { backgroundColor: C.amberSoft },
  catalogueModeText: { fontSize: 11, fontWeight: "800" },
  catalogueModeTextOffer: { color: C.primary },
  catalogueModeTextQuote: { color: C.amber },
  catalogueArrival: { color: C.secondary, fontSize: 11, fontWeight: "600" },
  catalogueFootnote: { color: C.secondary, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 18 },
  homeSearch: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, borderRadius: 17, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 10 },
  homeSearchInput: { flex: 1, minHeight: 48, color: C.ink, fontSize: 14, paddingVertical: 8 },
  homeTrustLine: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 7, paddingHorizontal: 3 },
  homeTrustText: { color: C.secondary, fontSize: 10, fontWeight: "600" },
  homeTrustDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: C.subtle, marginHorizontal: 2 },
  activeRequestCard: { backgroundColor: C.primarySoft, borderRadius: 20, padding: 16, marginTop: 12, borderWidth: 1, borderColor: "#D5E7DC" },
  activeRequestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  activeRequestEyebrow: { color: C.primary, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  activeRequestLiveDot: { width: 8, height: 8, borderRadius: 5, backgroundColor: C.primary },
  activeRequestTitle: { color: C.ink, fontSize: 16, lineHeight: 22, fontWeight: "800", marginTop: 9 },
  activeRequestDescription: { color: C.secondary, fontSize: 11, marginTop: 4 },
  activeRequestHelperRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12, marginTop: 11, borderTopWidth: 1, borderTopColor: "#D3E5D9" },
  activeRequestHelperPhoto: { width: 42, height: 42, borderRadius: 15, backgroundColor: C.surfaceMuted },
  activeRequestHelperName: { color: C.ink, fontSize: 12, fontWeight: "800" },
  activeRequestVerified: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  activeRequestVerifiedText: { color: C.primary, fontSize: 10, fontWeight: "700" },
  activeRequestFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14 },
  activeRequestTrust: { color: C.secondary, fontSize: 10, fontWeight: "600", flex: 1, paddingRight: 8 },
  activeTrackButton: { backgroundColor: C.primary, borderRadius: 999, minHeight: 48, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 6 },
  activeTrackText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  homeServicesGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10, marginTop: 2 },
  homeServiceIntro: { color: C.secondary, fontSize: 11, lineHeight: 17, marginTop: -5, marginBottom: 10 },
  homeServiceTile: { width: "48.2%", minHeight: 88, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", paddingHorizontal: 5, paddingVertical: 9, gap: 6 },
  homeServiceLabel: { color: C.ink, fontSize: 11, fontWeight: "700" },
  howItWorksRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  howItWorksIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  homeMoreTile: { backgroundColor: C.surfaceMuted, borderStyle: "dashed" },
  homeMoreIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: C.line, alignItems: "center", justifyContent: "center" },
  serviceSearchEmpty: { width: "100%", paddingVertical: 14, paddingHorizontal: 8 },
  homeFirstRequestCard: { alignItems: "center", paddingHorizontal: 18, paddingVertical: 17, marginTop: 16, borderRadius: 17, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  homeFirstRequestIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  homeFirstRequestTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  homeFirstRequestText: { color: C.secondary, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 4, marginBottom: 11 },
  rebookCard: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 17 },
  routineHintCard: { flexDirection: "row", alignItems: "flex-start", backgroundColor: C.amberSoft, borderRadius: 15, padding: 14, marginTop: 14, gap: 10 },
  routineHintTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  routineHintText: { color: C.secondary, fontSize: 11, lineHeight: 16, marginTop: 3, marginBottom: 8 },
  routineHintDismiss: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.7)" },
  messageSegments: { flexDirection: "row", backgroundColor: C.surfaceMuted, padding: 4, borderRadius: 14, marginBottom: 14 },
  messageSegment: { flex: 1, minHeight: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  messageSegmentActive: { backgroundColor: C.surface, elevation: 1 },
  messageSegmentText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  messageSegmentTextActive: { color: C.primary },
  helperContactActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  safetyShortcut: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 42, paddingHorizontal: 4, marginTop: 8 },
  safetyShortcutText: { flex: 1, color: C.primary, fontSize: 11, fontWeight: "800" },
  helperContactCard: { flexDirection: "row", alignItems: "center", gap: 9, padding: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, marginBottom: 9 },
  helperContactAvatar: { width: 43, height: 43, borderRadius: 22, backgroundColor: C.surfaceMuted },
  helperContactName: { color: C.ink, fontSize: 12, fontWeight: "800" },
  helperContactDetail: { color: C.secondary, fontSize: 10, marginTop: 2 },
  helperContactStatus: { color: C.primary, fontSize: 9, fontWeight: "700", marginTop: 3 },
  helperContactAction: { width: 34, height: 34, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  helperWhatsAppAction: { width: 34, height: 34, borderRadius: 12, backgroundColor: "#25A45A", alignItems: "center", justifyContent: "center" },
  messageEmptyCard: { alignItems: "center", padding: 20, borderWidth: 1, borderColor: C.line, borderRadius: 17, backgroundColor: C.surface, marginBottom: 15 },
  messageEmptyIcon: { width: 50, height: 50, borderRadius: 16, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  messageSectionSub: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 4, marginBottom: 9 },
  supportTopicsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  supportTopicChip: { minHeight: 36, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 999, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, flexDirection: "row", alignItems: "center", gap: 6 },
  supportTopicText: { color: C.ink, fontSize: 10, fontWeight: "700" },
  supportCaseCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 8 },
  supportCaseSelected: { borderColor: C.primary, borderWidth: 1.5 },
  supportConversationHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, marginBottom: 8 },
  supportOnlinePill: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: C.primarySoft },
  supportOnlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary },
  supportOnlineText: { color: C.primary, fontSize: 9, fontWeight: "800" },
  supportMessageBubble: { alignSelf: "flex-start", maxWidth: "88%", padding: 11, borderRadius: 15, borderTopLeftRadius: 5, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 8 },
  supportMessageMine: { alignSelf: "flex-end", backgroundColor: C.primarySoft, borderColor: "#CDE4D6", borderTopLeftRadius: 15, borderTopRightRadius: 5 },
  supportMessageAuthor: { color: C.secondary, fontSize: 9, marginBottom: 4 },
  supportMessageText: { color: C.ink, fontSize: 12, lineHeight: 17 },
  helpSearch: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 12, marginBottom: 14 },
  helpSearchInput: { flex: 1, minHeight: 46, color: C.ink, fontSize: 12, paddingVertical: 7 },
  helpTopicLabel: { color: C.secondary, fontSize: 9, fontWeight: "800", letterSpacing: 1, marginBottom: 8 },
  helpTopicGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  helpTopicCard: { minHeight: 42, paddingHorizontal: 11, borderRadius: 13, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, flexDirection: "row", alignItems: "center", gap: 6 },
  helpTopicCardActive: { backgroundColor: C.primary, borderColor: C.primary },
  helpTopicText: { color: C.ink, fontSize: 10, fontWeight: "700" },
  helpTopicTextActive: { color: "#FFFFFF" },
  faqCategory: { color: C.primary, fontSize: 9, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 3 },
  helpContactCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, backgroundColor: C.primarySoft, borderRadius: 16, marginTop: 17, marginBottom: 6 },
  helpContactIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
  helpContactTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  helpContactText: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 3 },
  addressPrivacyNote: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, backgroundColor: C.primarySoft, borderRadius: 14, marginTop: 10, marginBottom: 9 },
  savedAddressCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginBottom: 8 },
  savedAddressIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  savedAddressLabel: { color: C.secondary, fontSize: 9, fontWeight: "800", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.6 },
  savedAddressActions: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 7 },
  savedAddressAction: { minHeight: 30, paddingHorizontal: 8, borderRadius: 10, backgroundColor: C.primarySoft, flexDirection: "row", alignItems: "center", gap: 4 },
  savedAddressActionText: { color: C.primary, fontSize: 9, fontWeight: "800" },
  savedAddressValue: { color: C.ink, fontSize: 11, lineHeight: 16, fontWeight: "600" },
  savedAddressRemove: { width: 34, height: 34, borderRadius: 11, backgroundColor: C.dangerSoft, alignItems: "center", justifyContent: "center" },
  addressEmptyCard: { alignItems: "center", gap: 7, padding: 18, borderRadius: 16, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  currentLocationAction: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 62, padding: 12, borderRadius: 15, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 4, marginBottom: 10 },
  currentLocationIcon: { width: 39, height: 39, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  currentLocationTitle: { color: C.primary, fontSize: 12, fontWeight: "800" },
  currentLocationSub: { color: C.secondary, fontSize: 10, marginTop: 3 },
  addressMapWrap: { overflow: "hidden", borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginBottom: 13 },
  addressMap: { height: 150, width: "100%" },
  addressMapCaption: { flexDirection: "row", alignItems: "center", gap: 6, padding: 10 },
  addressMapCaptionText: { color: C.primary, fontSize: 10, fontWeight: "700" },
  addressHelperNote: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: -4, marginBottom: 4 },
  reviewTagsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  reviewTagChip: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  reviewTagChipActive: { backgroundColor: C.primarySoft, borderColor: C.primary },
  reviewTagText: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  reviewTagTextActive: { color: C.primary },
  notificationGroupHeading: { color: C.ink, fontSize: 12, fontWeight: "800", marginTop: 10, marginBottom: 7 },
  notificationUnread: { backgroundColor: C.primarySoft, borderRadius: 13, paddingHorizontal: 8, marginHorizontal: -8 },
  notificationUnreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.primary, marginRight: 2 },
  completedServiceHero: { alignItems: "center", justifyContent: "center", padding: 20, borderRadius: 19, backgroundColor: C.primarySoft, marginBottom: 11 },
  completedServiceIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", marginBottom: 9 },
  completedServiceTitle: { color: C.primaryDark, fontSize: 18, fontWeight: "800" },
  completedServiceText: { color: C.secondary, fontSize: 11, lineHeight: 16, textAlign: "center", marginTop: 4 },
  accountProfileHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 8, paddingBottom: 17 },
  accountProfileAvatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.primarySoft, borderWidth: 1, borderColor: "#C8E1D3", alignItems: "center", justifyContent: "center" },
  accountProfileInitials: { color: C.primary, fontSize: 19, fontWeight: "800" },
  accountGreeting: { color: C.secondary, fontSize: 9, fontWeight: "800", letterSpacing: 1.1, marginBottom: 4 },
  accountProfileName: { color: C.ink, fontSize: 18, fontWeight: "800" },
  accountProfileContact: { color: C.secondary, fontSize: 11, marginTop: 3 },
  accountEditButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  accountStatsCard: { flexDirection: "row", alignItems: "center", paddingVertical: 14, paddingHorizontal: 8, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 15 },
  accountStat: { flex: 1, alignItems: "center", gap: 3 },
  accountStatValue: { color: C.ink, fontSize: 19, fontWeight: "800" },
  accountStatLabel: { color: C.secondary, fontSize: 11, fontWeight: "600" },
  accountStatDivider: { width: 1, height: 31, backgroundColor: C.line },
  accountHelperBanner: { flexDirection: "row", alignItems: "center", gap: 11, padding: 15, borderRadius: 22, backgroundColor: C.sun, marginBottom: 7 },
  accountHelperIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(19,32,27,0.08)", alignItems: "center", justifyContent: "center" },
  accountHelperTitle: { color: C.ink, fontSize: 15, fontWeight: "800" },
  accountHelperDescription: { color: C.ink, fontSize: 11, lineHeight: 16, marginTop: 4 },
  accountHelperAction: { color: C.ink, fontSize: 11, fontWeight: "800", marginTop: 7 },
  accountGroupLabel: { color: C.secondary, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginTop: 18, marginBottom: 8 },
  accountMenuGroup: { borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 13 },
  accountSwitchCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 18 },
  accountSwitchIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  accountSignOut: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 17 },
  accountSignOutText: { color: C.danger, fontSize: 12, fontWeight: "800" },
  activityRequestCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 20, padding: 13, marginBottom: 10 },
  activityRequestMeta: { color: C.secondary, fontSize: 11, fontWeight: "700", marginTop: 4 },
  activityAddressRow: { flexDirection: "row", alignItems: "flex-start", gap: 6, marginTop: 10 },
  activityAddressText: { flex: 1, color: C.secondary, fontSize: 11, lineHeight: 16 },
  activityHelperRow: { flexDirection: "row", alignItems: "center", gap: 9, borderTopWidth: 1, borderColor: C.line, marginTop: 11, paddingTop: 10 },
  activityHelperName: { color: C.ink, fontSize: 11, fontWeight: "800" },
  activityHelperMeta: { color: C.secondary, fontSize: 9, marginTop: 2 },
  activityVerified: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999, backgroundColor: C.primarySoft },
  activityVerifiedText: { color: C.primary, fontSize: 9, fontWeight: "800" },
  activityMatchingText: { color: C.primary, fontSize: 10, fontWeight: "700", marginTop: 10 },
  activityCardActions: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderColor: C.line },
  activityRateAction: { minHeight: 48, paddingHorizontal: 10, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: C.primarySoft },
  activityRateText: { color: C.primary, fontSize: 11, fontWeight: "800" },
  activityDetailsAction: { minHeight: 48, marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9 },
  routineEmptyCard: { alignItems: "center", padding: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 18, marginBottom: 16 },
  routineEmptyIcon: { width: 52, height: 52, borderRadius: 17, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 11 },
  routineTemplateCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.surface, marginBottom: 9 },
  routineStartPill: { paddingHorizontal: 13, paddingVertical: 8, backgroundColor: C.primarySoft, borderRadius: 999 },
  routineStartText: { color: C.primary, fontSize: 11, fontWeight: "800" },
  activitySegments: { flexDirection: "row", backgroundColor: C.surfaceMuted, padding: 4, borderRadius: 14, marginBottom: 14 },
  activitySegment: { flex: 1, minHeight: 38, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  activitySegmentActive: { backgroundColor: C.surface, shadowColor: "#000000", shadowOpacity: 0.06, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  activitySegmentText: { color: C.secondary, fontSize: 12, fontWeight: "700" },
  activitySegmentTextActive: { color: C.primary },
  serviceGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 },
  serviceTile: { width: "48.2%", minHeight: 116, borderRadius: 17, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, padding: 13, justifyContent: "space-between" },
  serviceIconWrap: { width: 43, height: 43, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  serviceTileTitle: { color: C.ink, fontSize: 14, fontWeight: "700", marginTop: 12 },
  serviceTileDetail: { color: C.secondary, fontSize: 11, marginTop: 3 },
  activityCard: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 15 },
  activityTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  progressTrack: { height: 5, borderRadius: 5, backgroundColor: "#E8EDE8", overflow: "hidden", marginTop: 14, marginBottom: 9 },
  progressFill: { height: "100%", borderRadius: 5, backgroundColor: C.primary },
  cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 13 },
  priceTotal: { color: C.ink, fontSize: 22, fontWeight: "800", letterSpacing: -0.5 },
  cardTitle: { color: C.ink, fontSize: 14, fontWeight: "700", lineHeight: 20 },
  cardSub: { color: C.secondary, fontSize: 12, lineHeight: 18, marginTop: 4 },
  smallMuted: { color: C.subtle, fontSize: 11, lineHeight: 16 },
  linkText: { color: C.primary, fontSize: 11, fontWeight: "700" },
  simpleCard: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  routinePreview: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, padding: 12, borderRadius: 15, borderWidth: 1, borderColor: C.line, marginBottom: 8 },
  rowTitle: { color: C.ink, fontSize: 13, fontWeight: "700" },
  rowSub: { color: C.secondary, fontSize: 11, lineHeight: 16, marginTop: 3 },
  screenHeading: { flexDirection: "row", alignItems: "center", paddingBottom: 16, marginBottom: 4, gap: 12 },
  screenTitle: { color: C.ink, fontSize: 26, lineHeight: 33, fontWeight: "700", letterSpacing: -0.4 },
  screenSubtitle: { color: C.secondary, fontSize: 12, lineHeight: 17, marginTop: 4 },
  filterRow: { flexDirection: "row", gap: 8, marginBottom: 13 },
  filterChip: { minHeight: 48, borderRadius: 999, paddingHorizontal: 15, paddingVertical: 9, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, justifyContent: "center" },
  filterChipActive: { backgroundColor: C.primary, borderColor: C.primary },
  filterText: { color: C.secondary, fontSize: 12, fontWeight: "600" },
  filterTextActive: { color: "#FFFFFF", fontWeight: "800" },
  requestCard: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 15, marginBottom: 10 },
  requestCardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  statusPill: { flexDirection: "row", gap: 5, alignItems: "center", borderRadius: 30, paddingHorizontal: 9, paddingVertical: 6 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, fontWeight: "700" },
  emptyState: { alignItems: "center", paddingHorizontal: 22, paddingVertical: 32, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 18, marginTop: 5 },
  emptyIcon: { width: 55, height: 55, borderRadius: 19, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: C.ink, textAlign: "center" },
  emptyDetail: { color: C.secondary, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 6, marginBottom: 14 },
  infoStrip: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, borderRadius: 15, backgroundColor: C.primarySoft, marginBottom: 14 },
  infoStripText: { color: C.primaryDark, fontSize: 11, lineHeight: 16, flex: 1 },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 15, marginBottom: 15 },
  profileName: { color: C.ink, fontSize: 16, fontWeight: "700" },
  memberLabel: { color: C.primary, fontSize: 9, fontWeight: "800", letterSpacing: 1, marginTop: 6 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  menuIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  modeCard: { flexDirection: "row", gap: 10, alignItems: "center", backgroundColor: C.surface, borderRadius: 17, padding: 14, borderWidth: 1, borderColor: C.line, marginTop: 22 },
  modeIcon: { width: 39, height: 39, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  routineActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  routineEdit: { minHeight: 48, paddingHorizontal: 9, borderRadius: 11, backgroundColor: C.primarySoft, flexDirection: "row", alignItems: "center", gap: 4 },
  routineEditText: { color: C.primary, fontSize: 10, fontWeight: "800" },
  routineDelete: { width: 48, height: 48, borderRadius: 11, backgroundColor: C.dangerSoft, alignItems: "center", justifyContent: "center" },
  resetButton: { flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center", paddingVertical: 17 },
  resetText: { color: C.danger, fontSize: 12, fontWeight: "700" },
  versionText: { color: C.subtle, textAlign: "center", fontSize: 10, marginTop: 12 },
  helperStatusCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 19, padding: 16, marginBottom: 10 },
  helperStatusTop: { flexDirection: "row", alignItems: "center" },
  helperStatusTitle: { color: C.ink, fontSize: 16, fontWeight: "700" },
  helperStatusSub: { color: C.secondary, fontSize: 11, marginTop: 4 },
  helperStats: { borderTopWidth: 1, borderTopColor: C.line, marginTop: 15, paddingTop: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  helperStatValue: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "center" },
  helperStatLabel: { color: C.subtle, fontSize: 9, marginTop: 4, textAlign: "center" },
  statDivider: { width: 1, height: 28, backgroundColor: C.line },
  backHeader: { minHeight: 56, paddingHorizontal: 17, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.background },
  backButton: { width: 39, height: 39, borderRadius: 13, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  backTitle: { flex: 1, color: C.ink, fontSize: 16, fontWeight: "700", textAlign: "center" },
  backRight: { width: 39 },
  formTitle: { color: C.ink, fontSize: 21, lineHeight: 27, fontWeight: "700", marginBottom: 5 },
  formSubtitle: { color: C.secondary, fontSize: 12, lineHeight: 18, marginBottom: 16 },
  allServicesGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  chooseService: { width: "31.5%", minHeight: 83, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, alignItems: "flex-start", justifyContent: "space-between", padding: 9 },
  chooseServiceSelected: { borderColor: C.primary, backgroundColor: C.primarySoft },
  chooseServiceText: { fontSize: 11, color: C.ink, fontWeight: "600" },
  chooseServiceTextSelected: { color: C.primary, fontWeight: "800" },
  inputLabel: { color: C.ink, fontSize: 12, fontWeight: "700", marginTop: 13, marginBottom: 7 },
  inputHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  textInput: { minHeight: 52, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 13, paddingVertical: 12, color: C.ink, fontSize: 13, marginBottom: 5 },
  multilineInput: { minHeight: 90, textAlignVertical: "top" },
  locationAction: { flexDirection: "row", alignItems: "center", gap: 9, padding: 12, borderRadius: 13, backgroundColor: C.primarySoft, marginBottom: 9 },
  locationActionText: { color: C.primary, fontSize: 12, fontWeight: "700", flex: 1 },
  savedAddressChips: { gap: 7, paddingVertical: 5 },
  savedAddressChip: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 5, maxWidth: 280, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  savedAddressText: { color: C.secondary, fontSize: 10 },
  windowOptions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  windowOption: { minHeight: 48, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  windowOptionActive: { borderColor: C.primary, backgroundColor: C.primary },
  windowOptionText: { color: C.secondary, fontSize: 11, fontWeight: "600" },
  windowOptionTextActive: { color: "#FFFFFF", fontWeight: "800" },
  noticeBox: { flexDirection: "row", gap: 9, padding: 13, borderRadius: 14, backgroundColor: C.primarySoft, marginTop: 15, marginBottom: 9 },
  noticeText: { color: C.primaryDark, fontSize: 11, lineHeight: 17, flex: 1 },
  formFootnote: { color: C.subtle, fontSize: 11, lineHeight: 16, textAlign: "center", marginTop: 11 },
  requestHeaderSummary: { flexDirection: "row", alignItems: "center", gap: 11, paddingTop: 8, paddingBottom: 13, marginBottom: 5 },
  requestHeaderTitle: { color: C.ink, fontSize: 15, lineHeight: 21, fontWeight: "800", flexShrink: 1 },
  requestHeaderMeta: { color: C.secondary, fontSize: 11, lineHeight: 16, fontWeight: "500" },
  matchingSummaryCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15, borderRadius: 20, backgroundColor: C.primarySoft, marginBottom: 11 },
  matchingSummaryIcon: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  matchingSummaryPin: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  matchingSummaryTitle: { color: C.ink, fontSize: 14, fontWeight: "800" },
  matchingSummaryText: { color: C.secondary, fontSize: 11, lineHeight: 16 },
  cancelledSummaryCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 20, padding: 15, marginBottom: 11 },
  requestProgressRow: { flexDirection: "row", alignItems: "flex-start", paddingVertical: 4, paddingHorizontal: 1 },
  requestProgressItem: { flex: 1, minWidth: 0, alignItems: "center" },
  requestProgressNodeRow: { width: "100%", height: 18, alignItems: "center", justifyContent: "center" },
  requestProgressDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", zIndex: 1 },
  requestProgressDotDone: { backgroundColor: C.primary, borderColor: C.primary },
  requestProgressDotCurrent: { borderColor: C.primary, borderWidth: 2.2, backgroundColor: C.surface },
  requestProgressConnector: { position: "absolute", left: "50%", right: "-50%", top: 8, height: 2, backgroundColor: C.line, zIndex: 0 },
  requestProgressConnectorDone: { backgroundColor: C.primary },
  requestProgressLabel: { color: C.subtle, fontSize: 9, lineHeight: 12, textAlign: "center", marginTop: 6, minHeight: 24 },
  requestProgressLabelActive: { color: C.ink, fontWeight: "700" },
  requestDetailsAccordion: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 20, marginBottom: 11, overflow: "hidden" },
  requestDetailsAccordionToggle: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  requestDetailsAccordionTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  requestDetailsAccordionSummary: { color: C.secondary, fontSize: 10, lineHeight: 15 },
  requestDetailsAccordionBody: { borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 14, paddingVertical: 8 },
  requestQuietActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 52, marginTop: 3, marginBottom: 10, borderTopWidth: 1, borderTopColor: C.line },
  requestQuietAction: { flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 5 },
  requestCancelLink: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: -8, marginBottom: 4 },
  requestQuietActionText: { color: C.primary, fontSize: 11, fontWeight: "700" },
  requestQuietDangerText: { color: C.danger, fontSize: 11, fontWeight: "700" },
  detailIntro: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, marginBottom: 8 },
  detailCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 17, padding: 15, marginBottom: 11 },
  progressSteps: { marginTop: 17, paddingLeft: 2 },
  progressStep: { minHeight: 36, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  progressStepDot: { width: 17, height: 17, borderRadius: 9, borderWidth: 1.5, borderColor: "#C9D2CB", backgroundColor: C.surface, alignItems: "center", justifyContent: "center", zIndex: 1 },
  progressStepDone: { backgroundColor: C.primary, borderColor: C.primary },
  progressStepLine: { position: "absolute", left: 7, top: 16, height: 21, width: 2, backgroundColor: "#E1E7E1" },
  progressStepLineDone: { backgroundColor: C.primary },
  progressStepText: { color: C.subtle, fontSize: 11, marginTop: 1 },
  progressStepTextDone: { color: C.ink, fontWeight: "700" },
  detailRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: "#F0F2EF" },
  detailLabel: { color: C.subtle, fontSize: 11, width: 92 },
  detailValue: { flex: 1, color: C.ink, fontSize: 12, lineHeight: 17 },
  helperIdentity: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 13 },
  ratingLine: { color: C.amber, fontSize: 10, fontWeight: "600", marginTop: 5 },
  verifiedMark: { width: 31, height: 31, borderRadius: 11, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  pendingBadge: { alignSelf: "flex-start", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: "#FFF4E5" },
  pendingBadgeText: { color: "#9A5B12", fontSize: 9, fontWeight: "800", letterSpacing: 0.5 },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, backgroundColor: C.primarySoft },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary },
  liveBadgeText: { fontSize: 9, color: C.primary, fontWeight: "800" },
  nativeMapWrap: { height: 190, borderRadius: 15, overflow: "hidden", marginTop: 12, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  nativeMap: { width: "100%", height: "100%" },
  locationSummary: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 },
  locationMapIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  codeCard: { padding: 18, borderRadius: 18, backgroundColor: C.primaryDark, marginBottom: 13 },
  codeEyebrow: { color: "#D8EADF", fontSize: 9, fontWeight: "800", letterSpacing: 1.3, textAlign: "center" },
  codeValue: { color: "#FFFFFF", fontSize: 29, letterSpacing: 4, fontWeight: "800", textAlign: "center", marginVertical: 11 },
  codeHelp: { color: "#D8EADF", fontSize: 11, lineHeight: 17, textAlign: "center", marginBottom: 10 },
  supportHeader: { flexDirection: "row", alignItems: "center", gap: 11, padding: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, marginBottom: 14 },
  supportAvatar: { width: 43, height: 43, borderRadius: 15, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  onlineDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#4EAC7D" },
  messageBubble: { maxWidth: "88%", padding: 12, borderRadius: 15, marginBottom: 9 },
  messageSupport: { alignSelf: "flex-start", backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderTopLeftRadius: 5 },
  messageCustomer: { alignSelf: "flex-end", backgroundColor: C.primary, borderTopRightRadius: 5 },
  messageText: { color: C.ink, fontSize: 12, lineHeight: 18 },
  messageTextCustomer: { color: "#FFFFFF" },
  messageTime: { color: C.subtle, fontSize: 9, marginTop: 6 },
  messageTimeCustomer: { color: "#D3E8DC", textAlign: "right" },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 13 },
  composerInput: { flex: 1, minHeight: 45, maxHeight: 100, borderRadius: 15, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 13, paddingVertical: 10, color: C.ink, fontSize: 12 },
  sendButton: { width: 43, height: 43, borderRadius: 15, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  actionRow: { flexDirection: "row", gap: 9 },
  notificationEmpty: { color: C.secondary, fontSize: 11, lineHeight: 16, paddingVertical: 12 },
  notificationRow: { flexDirection: "row", gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.line },
  notificationIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  notificationAction: { paddingVertical: 16 },
  addressRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  addressText: { flex: 1, color: C.ink, fontSize: 12, lineHeight: 17 },
  dateTimeCard: { borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.surface, paddingHorizontal: 12, marginTop: 8, marginBottom: 12 },
  dateTimeAction: { minHeight: 61, flexDirection: "row", alignItems: "center", gap: 11, borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 9 },
  dateTimeLabel: { color: C.secondary, fontSize: 9, fontWeight: "700" },
  dateTimeValue: { color: C.ink, fontSize: 12, fontWeight: "800", marginTop: 3 },
  requestReviewHero: { alignItems: "center", backgroundColor: C.primarySoft, borderRadius: 18, padding: 18, marginBottom: 14 },
  issueRequestSummary: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 13, marginBottom: 12 },
  issueCategoryList: { gap: 7, marginBottom: 15 },
  issueCategory: { minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 13 },
  issueCategoryActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  issueCategoryText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  issueCategoryTextActive: { color: C.primary, fontWeight: "800" },
  issueReportCard: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 15, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, padding: 13, marginTop: 8 },
  issueReportTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  issueReportDetail: { color: C.secondary, fontSize: 9, lineHeight: 14, marginTop: 3 },
  weekDayGrid: { flexDirection: "row", gap: 7, justifyContent: "space-between", marginBottom: 18 },
  weekDayChip: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
  weekDayChipActive: { backgroundColor: C.primarySoft, borderColor: C.primary },
  weekDayText: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  weekDayTextActive: { color: C.primary, fontWeight: "900" },
  helpHero: { alignItems: "center", backgroundColor: C.primarySoft, borderRadius: 18, padding: 18, marginBottom: 18 },
  helpHeroIcon: { width: 50, height: 50, borderRadius: 16, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  helpHeroTitle: { color: C.ink, fontSize: 18, fontWeight: "800" },
  helpHeroSub: { color: C.secondary, fontSize: 11, marginTop: 5, textAlign: "center" },
  faqCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 13, marginBottom: 8 },
  faqQuestion: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10 },
  faqQuestionText: { flex: 1, color: C.ink, fontSize: 12, fontWeight: "800", lineHeight: 17 },
  faqAnswer: { color: C.secondary, fontSize: 11, lineHeight: 17, paddingBottom: 13 },
  placeholderHero: { alignItems: "center", borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 18, padding: 19, marginBottom: 20 },
  placeholderIcon: { width: 55, height: 55, borderRadius: 17, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  placeholderTitle: { color: C.ink, fontSize: 17, fontWeight: "800", textAlign: "center" },
  placeholderSub: { color: C.secondary, fontSize: 11, lineHeight: 17, textAlign: "center", marginTop: 7 },
  futureListRow: { flexDirection: "row", alignItems: "flex-start", gap: 9, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  futureListText: { color: C.secondary, flex: 1, fontSize: 11, lineHeight: 16 },
  privacyIntro: { backgroundColor: C.primarySoft, borderRadius: 17, padding: 16, marginBottom: 18 },
  privacyIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", marginBottom: 11 },
  privacyTitle: { color: C.ink, fontSize: 17, fontWeight: "800" },
  privacyDetail: { color: C.secondary, fontSize: 11, lineHeight: 17, marginTop: 6 },
  privacyDataRow: { borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 12 },
  privacyRowTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  privacyRowDetail: { color: C.secondary, fontSize: 10, lineHeight: 16, marginTop: 4 },
  opsPreviewBanner: { backgroundColor: C.primaryDark, borderRadius: 18, padding: 16, marginBottom: 14 },
  opsPreviewTag: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 12 },
  opsPreviewTagText: { color: "#FFFFFF", fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  opsPreviewTitle: { color: "#FFFFFF", fontSize: 20, fontWeight: "800" },
  opsPreviewSub: { color: "#DCEBE1", fontSize: 11, lineHeight: 17, marginTop: 5 },
  opsSectionTabs: { gap: 7, paddingBottom: 14 },
  opsSectionTab: { minHeight: 37, paddingHorizontal: 13, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, justifyContent: "center" },
  opsSectionTabActive: { backgroundColor: C.primarySoft, borderColor: C.primary },
  opsSectionTabText: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  opsSectionTabTextActive: { color: C.primary, fontWeight: "900" },
  opsSectionTitle: { color: C.ink, fontSize: 15, fontWeight: "800", marginBottom: 11 },
  opsMetricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9, marginBottom: 13 },
  opsMetricCard: { width: "48%", flexGrow: 1, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 14, padding: 13 },
  opsMetricValue: { color: C.ink, fontSize: 23, fontWeight: "900" },
  opsMetricLabel: { color: C.secondary, fontSize: 10, marginTop: 3 },
  opsSectionCard: { borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 15, padding: 14, marginBottom: 11 },
  opsCardTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  opsCardValue: { color: C.primary, fontSize: 16, fontWeight: "900", marginTop: 8 },
  opsCardDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 4 },
  opsPendingPill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: C.amberSoft, borderRadius: 10, marginTop: 10 },
  opsPendingText: { color: C.secondary, fontSize: 8, fontWeight: "900", letterSpacing: 0.4 },
  opsPendingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.amber },
  opsRuleRow: { flexDirection: "row", alignItems: "flex-start", gap: 9, paddingTop: 11 },
  opsRuleText: { flex: 1, color: C.secondary, fontSize: 10, lineHeight: 15 },
  opsListCard: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 14, padding: 12, marginBottom: 8 },
  opsDisclaimer: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, borderRadius: 13, backgroundColor: "#FBF4E8", marginTop: 14 },
  opsDisclaimerText: { color: C.secondary, fontSize: 9, lineHeight: 14, flex: 1 },
  supportCasesSection: { marginBottom: 13 },
  supportCaseIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  reviewHero: { alignItems: "center", backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 18, marginBottom: 20 },
  reviewAvatar: { width: 54, height: 54, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: C.primarySoft, marginBottom: 12 },
  reviewHeadline: { color: C.ink, fontSize: 18, fontWeight: "800" },
  reviewSub: { color: C.secondary, fontSize: 11, marginTop: 5, textAlign: "center" },
  ratingPicker: { flexDirection: "row", justifyContent: "center", gap: 9, paddingVertical: 12 },
  ratingStarButton: { minWidth: 40, minHeight: 45, alignItems: "center", justifyContent: "center" },
  ratingLabel: { color: C.primary, textAlign: "center", fontSize: 12, fontWeight: "800", marginBottom: 17 },
  reviewComment: { minHeight: 120, paddingTop: 13, lineHeight: 19 },
  reviewCounter: { textAlign: "right", color: C.subtle, fontSize: 10, marginTop: 5, marginBottom: 12 },
  savedReviewStars: { flexDirection: "row", gap: 4, marginTop: 9 },
  preferenceGroup: { borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 14 },
  preferenceRow: { minHeight: 82, flexDirection: "row", alignItems: "center", gap: 16, borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 12 },
  preferenceTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  preferenceDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 4 },
  helperApplicationAvailabilityCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 15, padding: 14, marginTop: 10, marginBottom: 12 },
  helperApplicationValueTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  helperApplicationValueDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 3 },
  helperApplicationConsentRow: { flexDirection: "row", alignItems: "flex-start", gap: 9, paddingVertical: 13, marginBottom: 9 },
  helperApplicationConsentText: { color: C.secondary, fontSize: 11, lineHeight: 17, flex: 1 },
  helperAreaGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2, marginBottom: 10 },
  helperAreaChip: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 11, paddingVertical: 9 },
  helperAreaChipActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  helperAreaText: { color: C.secondary, fontSize: 11, fontWeight: "600" },
  helperAreaTextActive: { color: C.primary, fontWeight: "800" },
  helperChoiceList: { gap: 7 },
  helperChoice: { minHeight: 52, borderWidth: 1, borderColor: C.line, borderRadius: 13, backgroundColor: C.surface, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 10 },
  helperChoiceActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  helperChoiceText: { color: C.ink, fontSize: 11, fontWeight: "600", flex: 1 },
  helperChoiceTextActive: { color: C.primary, fontWeight: "800" },
  safetyIntro: { backgroundColor: C.primaryDark, borderRadius: 19, padding: 18, marginBottom: 16 },
  safetyIntroIcon: { width: 49, height: 49, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center", marginBottom: 13 },
  safetyIntroTitle: { color: "#FFFFFF", fontSize: 19, fontWeight: "800" },
  safetyIntroDetail: { color: "#DCEBE1", fontSize: 12, lineHeight: 18, marginTop: 6 },
  safetyTip: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.line },
  safetyTipIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  safetyTipTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  safetyTipDetail: { color: C.secondary, fontSize: 11, lineHeight: 17, marginTop: 4 },
  safetyWarning: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 13, borderRadius: 14, backgroundColor: "#FBF4E8", marginTop: 16 },
  safetyWarningText: { color: C.secondary, fontSize: 10, lineHeight: 16, flex: 1 },
  savedAddressPrimary: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, borderWidth: 1, borderColor: C.primary, borderRadius: 20, backgroundColor: C.primarySoft, marginBottom: 9 },
  savedAddressPrimaryIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  savedAddressPrimaryEyebrow: { color: C.primary, fontSize: 11, fontWeight: "800", letterSpacing: 0.7 },
  savedAddressPrimaryText: { color: C.ink, fontSize: 13, lineHeight: 18, fontWeight: "700", marginTop: 3 },
  savedAddressChange: { minWidth: 48, minHeight: 48, paddingHorizontal: 10, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  savedAddressChangeText: { color: C.primary, fontSize: 11, fontWeight: "800" },
  savedAddressChipActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  savedAddressTextActive: { color: C.primary, fontWeight: "800" },
  backendDependencyNote: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, borderRadius: 16, backgroundColor: C.amberSoft, borderWidth: 1, borderColor: "#F0D6A7", marginVertical: 8 },
  backendDependencyText: { flex: 1, color: C.ink, fontSize: 11, lineHeight: 16 },
  offerInputRow: { minHeight: 68, flexDirection: "row", alignItems: "center", paddingHorizontal: 15, borderRadius: 19, borderWidth: 1.5, borderColor: C.primary, backgroundColor: C.surface, marginTop: 12 },
  offerCurrency: { color: C.ink, fontSize: 25, fontWeight: "800", marginRight: 8 },
  offerInput: { flex: 1, minWidth: 0, color: C.ink, fontSize: 25, fontWeight: "800", paddingVertical: 10 },
  offerInputSuffix: { color: C.secondary, fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  priceGuideText: { color: C.primary, fontSize: 12, fontWeight: "800", marginTop: 15 },
  priceGaugeTrack: { height: 10, borderRadius: 8, backgroundColor: "#F4E6CE", marginTop: 10, overflow: "hidden" },
  priceGaugeFill: { width: "66%", height: 10, borderRadius: 8, backgroundColor: C.primarySoft },
  priceGaugeMarker: { position: "absolute", left: "66%", top: -2, width: 4, height: 14, borderRadius: 3, backgroundColor: C.primary },
  priceGaugeLabels: { flexDirection: "row", justifyContent: "space-between", marginTop: 5 },
  priceGaugeFair: { color: C.primary, fontSize: 11, fontWeight: "800" },
  quickPriceWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 11 },
  quickPriceChip: { minHeight: 48, paddingHorizontal: 12, borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
  quickPriceChipActive: { borderColor: C.primary, backgroundColor: C.primary },
  quickPriceText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  quickPriceTextActive: { color: "#FFFFFF", fontWeight: "800" },
  quoteExplainerCard: { padding: 15, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginBottom: 12 },
  quoteExplainerStep: { flexDirection: "row", alignItems: "flex-start", gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  quoteExplainerNumber: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  quoteExplainerNumberText: { color: C.primary, fontSize: 13, fontWeight: "800" },
  offersPanel: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 14, marginBottom: 11, gap: 10 },
  offersPanelHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  offersPanelTitle: { color: C.ink, fontSize: 15, fontWeight: "800" },
  offersPanelSubtitle: { color: C.secondary, fontSize: 11, lineHeight: 16 },
  offersExpiryNotice: { minHeight: 34, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 10, borderRadius: 999, backgroundColor: C.amberSoft },
  offersExpiryText: { color: C.amber, fontSize: 11, fontWeight: "800" },
  offersExpiredNotice: { minHeight: 34, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderRadius: 12, backgroundColor: C.dangerSoft },
  offersExpiredText: { color: C.danger, fontSize: 11, lineHeight: 15, flex: 1, fontWeight: "700" },
  offersOpeningPrice: { padding: 12, borderRadius: 15, backgroundColor: C.primarySoft },
  offersOpeningLabel: { color: C.secondary, fontSize: 10, letterSpacing: 0.7, fontWeight: "800" },
  offersOpeningValue: { color: C.primary, fontSize: 22, fontWeight: "800", marginTop: 3 },
  offerListCard: { padding: 13, borderRadius: 19, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, gap: 10 },
  offerListIdentityRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  offerListHelperName: { color: C.ink, fontSize: 13, fontWeight: "800" },
  offerListHelperMeta: { color: C.secondary, fontSize: 10, lineHeight: 14 },
  offerStatePill: { maxWidth: 132, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999, backgroundColor: C.surfaceMuted },
  offerStatePillAccepted: { backgroundColor: C.primarySoft },
  offerStatePillExpired: { backgroundColor: C.dangerSoft },
  offerStateText: { color: C.secondary, fontSize: 9, fontWeight: "800", textAlign: "center" },
  offerStateTextAccepted: { color: C.primary },
  offerStateTextExpired: { color: C.danger },
  offerListPriceRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 },
  offerListPriceLabel: { color: C.secondary, fontSize: 10, letterSpacing: 0.6, fontWeight: "800" },
  offerListPrice: { color: C.primary, fontSize: 23, lineHeight: 29, fontWeight: "800" },
  offerListYourPrice: { color: C.secondary, fontSize: 10, lineHeight: 15 },
  offerListDifference: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999, backgroundColor: C.surfaceMuted },
  offerListDifferenceText: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  offerListMessage: { color: C.secondary, fontSize: 11, lineHeight: 16, fontStyle: "italic", backgroundColor: C.surfaceMuted, borderRadius: 12, padding: 10 },
  offerListActions: { flexDirection: "row", gap: 8 },
  offerListChatAction: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 3, borderTopWidth: 1, borderTopColor: C.line },
  offerListChatText: { flex: 1, color: C.primary, fontSize: 11, fontWeight: "700" },
  offerListWaiting: { color: C.secondary, fontSize: 11, lineHeight: 16 },
  offersPaymentNote: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 8, padding: 11, borderRadius: 14, backgroundColor: C.primarySoft },
  offersPaymentText: { flex: 1, color: C.primaryDark, fontSize: 11, lineHeight: 16, fontWeight: "600" },
  offersEmptyState: { paddingVertical: 10, paddingHorizontal: 2 },
  priceOfferCard: { padding: 12, borderRadius: 16, backgroundColor: C.primarySoft, marginBottom: 10 },
  priceOfferAmount: { color: C.primary, fontSize: 22, fontWeight: "800", marginTop: 3 },
  negotiationLoading: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  counterOfferCard: { padding: 12, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 10, gap: 9 },
  counterOfferHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  counterExpiry: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderRadius: 999, backgroundColor: C.amberSoft },
  counterExpiryExpired: { backgroundColor: C.dangerSoft },
  counterExpiryText: { color: C.amber, fontSize: 11, fontWeight: "800" },
  counterExpiryTextExpired: { color: C.danger },
  counterComparisonRow: { flexDirection: "row", gap: 8 },
  counterComparisonCell: { flex: 1, padding: 10, borderRadius: 13, backgroundColor: C.surfaceMuted },
  counterSuggestedPrice: { padding: 10, borderRadius: 13, backgroundColor: C.surfaceMuted },
  counterComparisonLabel: { color: C.secondary, fontSize: 11, fontWeight: "800", letterSpacing: 0.5 },
  counterComparisonValue: { color: C.primary, fontSize: 17, fontWeight: "800", marginTop: 4 },
  counterDifference: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  counterHelperReason: { color: C.secondary, fontSize: 12, lineHeight: 18, fontStyle: "italic" },
  counterInputArea: { gap: 8, paddingTop: 8 },
  counterOfferNotice: { flexDirection: "row", alignItems: "center", gap: 7, padding: 9, borderRadius: 12, backgroundColor: C.primarySoft },
  counterOfferNoticeText: { color: C.primaryDark, fontSize: 11, lineHeight: 16, flex: 1 },
  tabBar: { minHeight: 76, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6, paddingHorizontal: 9, flexDirection: "row", justifyContent: "space-around", alignItems: "center" },
  tabItem: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 58, paddingVertical: 2 },
  tabActivePill: { minWidth: 62, minHeight: 54, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 27, alignItems: "center", justifyContent: "center" },
  tabActivePillSelected: { backgroundColor: C.primarySoft },
  tabIconWrap: { width: 34, height: 25, alignItems: "center", justifyContent: "center" },
  tabLabel: { color: C.subtle, fontSize: 11, fontWeight: "600", marginTop: 2 },
  tabLabelActive: { color: C.primary, fontWeight: "800" },

});

class StartupErrorBoundary extends React.Component<React.PropsWithChildren, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: Error) {
    console.error("[Neighbourhood Help startup error]", error);
    Observe.reportError(error, { attributes: { "app.phase": "startup-render" } });
  }

  render() {
    if (this.state.message) {
      return (
        <View style={{ flex: 1, backgroundColor: "#F4F7FB", justifyContent: "center", padding: 28 }}>
          <StatusBar barStyle="dark-content" />
          <View style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: "#E8EFFD", alignItems: "center", justifyContent: "center", marginBottom: 22 }}>
            <Ionicons name="alert-circle-outline" size={30} color="#1746B8" />
          </View>
          <Text style={{ color: "#14213D", fontSize: 24, fontWeight: "800", marginBottom: 10 }}>Neighbourhood Help couldn't open</Text>
          <Text style={{ color: "#536078", fontSize: 15, lineHeight: 22, marginBottom: 12 }}>The app encountered a startup error. Please take a screenshot of this message.</Text>
          <Text selectable style={{ color: "#A12B35", fontSize: 13, lineHeight: 19 }}>{this.state.message}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular, Poppins_600SemiBold, Poppins_700Bold, Poppins_800ExtraBold, Poppins_900Black,
  });
  if (!fontsLoaded && !fontError) return <SafeAreaProvider><View style={{ flex: 1, backgroundColor: C.background, alignItems: "center", justifyContent: "center", gap: 10 }}><ActivityIndicator color={C.primary} /><NativeText style={{ color: C.secondary, fontSize: 11 }}>Loading Neighbourhood Help…</NativeText></View></SafeAreaProvider>;
  return <SafeAreaProvider><StartupErrorBoundary><NativeApp /></StartupErrorBoundary></SafeAreaProvider>;
}


function amountToMinor(value: string): number | null {
  const trimmed = value.trim();
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1000000000) return null;
  return Math.round(amount * 100);
}

function AdminServicesScreen({ onBack }: { onBack: () => void }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [supportQueue, setSupportQueue] = useState<AdminSupportQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [section, setSection] = useState<"services" | "areas" | "quotes" | "support" | "settings">("services");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [newServiceMode, setNewServiceMode] = useState(false);
  const [newServiceId, setNewServiceId] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [serviceDescription, setServiceDescription] = useState("");
  const [serviceIcon, setServiceIcon] = useState("apps-outline");
  const [serviceActive, setServiceActive] = useState(true);
  const [fixedPrice, setFixedPrice] = useState("");
  const [priceCurrency, setPriceCurrency] = useState("");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [areaName, setAreaName] = useState("");
  const [areaActive, setAreaActive] = useState(true);
  const [supportPhone, setSupportPhone] = useState("");
  const [quoteRequestId, setQuoteRequestId] = useState("");
  const [quoteScope, setQuoteScope] = useState("");
  const [quoteLabour, setQuoteLabour] = useState("");
  const [quoteMaterials, setQuoteMaterials] = useState("");
  const [quoteTransport, setQuoteTransport] = useState("");
  const [quoteFee, setQuoteFee] = useState("");
  const [quoteCurrency, setQuoteCurrency] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});

  const refresh = async (preferredServiceId?: string) => {
    setLoading(true); setError("");
    try {
      const [nextOverview, nextSupport] = await Promise.all([getAdminOverview(), getAdminSupportQueue()]);
      setOverview(nextOverview); setSupportQueue(nextSupport);
      setSupportPhone(nextOverview.support_contact?.phone_e164 ?? "");
      const nextSelectedServiceId = preferredServiceId ?? selectedServiceId;
      if (nextSelectedServiceId && nextOverview.services.some((item) => item.id === nextSelectedServiceId)) setSelectedServiceId(nextSelectedServiceId);
      else setSelectedServiceId(nextOverview.services[0]?.id ?? "");
      if (!quoteRequestId && nextOverview.requests[0]) setQuoteRequestId(nextOverview.requests[0].id);
    } catch (e) { setError(e instanceof Error ? e.message : "This account cannot access the operations workspace."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);

  const selectedService = overview?.services.find((item) => item.id === selectedServiceId) ?? null;
  const currentPrice = overview?.fixed_prices.find((item) => item.service_id === selectedServiceId && item.active) ?? null;
  useEffect(() => {
    if (!selectedService) return;
    setServiceName(selectedService.name); setServiceDescription(selectedService.description); setServiceIcon(selectedService.icon); setServiceActive(selectedService.active);
    setFixedPrice(currentPrice ? (currentPrice.amount_minor / 100).toFixed(2) : ""); setPriceCurrency(currentPrice?.currency ?? "");
  }, [selectedService?.id, selectedService?.updated_at, currentPrice?.amount_minor, currentPrice?.currency]);
  const selectedArea = overview?.areas.find((item) => item.id === areaId) ?? null;
  const selectedRequest = overview?.requests.find((item) => item.id === quoteRequestId) ?? null;
  useEffect(() => { if (selectedArea) { setAreaName(selectedArea.name); setAreaActive(selectedArea.active); } }, [selectedArea?.id]);

  const saveService = async () => {
    if (!selectedService && !newServiceMode) return;
    const id = newServiceMode ? newServiceId.trim().toLowerCase() : selectedService!.id;
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(id)) { setNotice("Use a service ID with 2–40 lowercase letters, numbers, hyphens or underscores."); return; }
    if (!serviceName.trim()) { setNotice("Enter a customer-facing service name."); return; }
    if (!serviceDescription.trim()) { setNotice("Add a short description customers can understand."); return; }
    if (!serviceIcon.trim()) { setNotice("Enter an icon name for this service."); return; }
    setBusy(true); setNotice("");
    try { await saveAdminService({ id, name: serviceName.trim(), description: serviceDescription.trim(), icon: serviceIcon.trim(), active: serviceActive }); setNewServiceMode(false); setSelectedServiceId(id); await refresh(id); setNotice("Service catalogue entry saved."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Service could not be saved."); }
    finally { setBusy(false); }
  };
  const savePrice = async () => {
    const minor = amountToMinor(fixedPrice);
    if (!selectedService || minor === null || minor <= 0 || !/^[A-Z]{3}$/.test(priceCurrency.trim().toUpperCase())) { setNotice("Enter a positive price and a three-letter currency code. Do not enter an unapproved price."); return; }
    setBusy(true); setNotice("");
    try { await setAdminFixedPrice({ serviceId: selectedService.id, amountMinor: minor, currency: priceCurrency.trim().toUpperCase() }); await refresh(); setNotice("Fixed service price saved. The catalogue price is now active."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Price could not be saved."); }
    finally { setBusy(false); }
  };
  const clearPrice = async () => {
    if (!selectedService) return;
    setBusy(true); setNotice("");
    try { await clearAdminFixedPrice(selectedService.id); await refresh(); setFixedPrice(""); setNotice("Fixed price removed. New requests for this service will not be charged until a new fixed price or approved quote exists."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Price could not be cleared."); }
    finally { setBusy(false); }
  };
  const saveArea = async () => {
    if (areaName.trim().length < 2) { setNotice("Enter a neighbourhood name."); return; }
    setBusy(true); setNotice("");
    try { await saveAdminArea({ id: areaId, name: areaName.trim(), active: areaActive }); await refresh(); setAreaId(null); setAreaName(""); setAreaActive(true); setNotice("Service area saved."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Area could not be saved."); }
    finally { setBusy(false); }
  };
  const saveSupportContact = async () => {
    const normalized = supportPhone.trim();
    if (normalized && !/^\+[1-9][0-9]{7,14}$/.test(normalized)) { setNotice("Use the official number in international format, for example +2348012345678."); return; }
    setBusy(true); setNotice("");
    try { await setAdminSupportPhone(normalized || null); await refresh(); setNotice(normalized ? "Official support number saved. Call Support buttons will use this number." : "Support phone cleared. In-app messaging remains available."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Support phone could not be saved."); }
    finally { setBusy(false); }
  };
  const clearSupportPhone = async () => {
    setBusy(true); setNotice("");
    try {
      await setAdminSupportPhone(null);
      setSupportPhone("");
      await refresh();
      setNotice("Support phone cleared. In-app messaging remains available.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not clear the support number."); }
    finally { setBusy(false); }
  };
  const createQuote = async () => {
    const labour = amountToMinor(quoteLabour || "0");
    const materials = quoteMaterials.trim() ? amountToMinor(quoteMaterials) : 0;
    const transport = quoteTransport.trim() ? amountToMinor(quoteTransport) : 0;
    const fee = quoteFee.trim() ? amountToMinor(quoteFee) : 0;
    if (!selectedRequest || quoteScope.trim().length < 10 || labour === null || materials === null || transport === null || fee === null || !/^[A-Z]{3}$/.test(quoteCurrency.trim().toUpperCase())) { setNotice("Choose an unpaid matching request and enter the scope, itemised amounts and currency. Use 0 for any item that does not apply."); return; }
    setBusy(true); setNotice("");
    try {
      await createAdminServiceQuote({ requestId: selectedRequest.id, scopeDescription: quoteScope.trim(), labourMinor: labour, materialsMinor: materials, transportMinor: transport, platformFeeMinor: fee, currency: quoteCurrency.trim().toUpperCase(), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() });
      await refresh(); setQuoteScope(""); setQuoteLabour(""); setQuoteMaterials(""); setQuoteTransport(""); setQuoteFee(""); setNotice("Itemised estimate sent to the customer for approval. Checkout remains unavailable until the customer approves it.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "Estimate could not be sent."); }
    finally { setBusy(false); }
  };
  const sendReply = async (caseId: string) => {
    const message = (replies[caseId] ?? "").trim(); if (!message) return;
    setBusy(true); setNotice("");
    try { await replyAdminSupportCase(caseId, message); setReplies((previous) => ({ ...previous, [caseId]: "" })); await refresh(); setNotice("Reply sent to the customer."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Reply could not be sent."); }
    finally { setBusy(false); }
  };
  const closeCase = async (caseId: string) => {
    setBusy(true); setNotice("");
    try { await closeAdminSupportCase(caseId, true); await refresh(); setNotice("Support case marked resolved."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Support case could not be closed."); }
    finally { setBusy(false); }
  };

  const tabs: Array<{ id: typeof section; label: string }> = [
    { id: "services", label: "Services" }, { id: "areas", label: "Areas" }, { id: "quotes", label: "Quotes" }, { id: "support", label: "Support" }, { id: "settings", label: "Settings" },
  ];
  const inputStyle = [styles.textInput, { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, marginTop: 6, marginBottom: 10 }];
  const labelStyle = { color: C.secondary, fontSize: 12, fontWeight: "700" as const, marginTop: 8 };
  const sectionCard = { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 12, gap: 6 };

  return <View style={styles.flex}>
    <BackHeader title="Operations administration" onBack={onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.opsPreviewBanner}><View style={styles.opsPreviewTag}><Ionicons name="shield-checkmark-outline" size={13} color="#FFFFFF" /><Text style={styles.opsPreviewTagText}>ROLE-PROTECTED WORKSPACE</Text></View><Text style={styles.opsPreviewTitle}>Services & support</Text><Text style={styles.opsPreviewSub}>Manage the public catalogue, price approvals, customer estimates and support contact. Every change is permission-checked and audited on the server.</Text></View>
      <AppButton label="Refresh operations data" icon="refresh-outline" variant="secondary" loading={loading} onPress={() => { void refresh(); }} />
      {error ? <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.danger} /><Text style={styles.noticeText}>{error}</Text></View> : null}
      {notice ? <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>{notice}</Text></View> : null}
      {overview ? <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 12 }}>{tabs.map((tab) => <Pressable key={tab.id} onPress={() => setSection(tab.id)} style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 20, backgroundColor: section === tab.id ? C.primary : C.surfaceMuted }}><Text style={{ color: section === tab.id ? "#FFFFFF" : C.secondary, fontWeight: "700" }}>{tab.label}</Text></Pressable>)}</ScrollView>
        {section === "services" ? <>
          <View style={sectionCard}><Text style={styles.sectionTitle}>Service catalogue</Text><Text style={styles.cardSub}>Select a service to edit how customers see it. Turning a service off prevents new requests for it.</Text>
            <AppButton label="Add a new service" icon="add-circle-outline" variant="secondary" onPress={() => { setNewServiceMode(true); setSelectedServiceId(""); setNewServiceId(""); setServiceName(""); setServiceDescription(""); setServiceIcon("apps-outline"); setServiceActive(true); }} />
            {overview.services.map((item) => <Pressable key={item.id} onPress={() => { setNewServiceMode(false); setSelectedServiceId(item.id); }} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontWeight: "700" }}>{item.name}</Text><Text style={styles.smallMuted}>{item.id} · {item.active ? "Active" : "Hidden"}</Text></View><Ionicons name={selectedServiceId === item.id ? "radio-button-on" : "radio-button-off"} size={20} color={C.primary} /></Pressable>)}
          </View>
          {selectedService || newServiceMode ? <View style={sectionCard}><Text style={styles.sectionTitle}>{newServiceMode ? "Create a service" : `Edit ${selectedService!.name}`}</Text>
            <Text style={labelStyle}>Service ID</Text><TextInput value={newServiceMode ? newServiceId : selectedService!.id} onChangeText={newServiceMode ? setNewServiceId : undefined} editable={newServiceMode} autoCapitalize="none" style={inputStyle} placeholder="e.g. home_repairs" />
            <Text style={labelStyle}>Customer-facing name</Text><TextInput value={serviceName} onChangeText={setServiceName} style={inputStyle} maxLength={80} />
            <Text style={labelStyle}>Description</Text><TextInput value={serviceDescription} onChangeText={setServiceDescription} style={inputStyle} maxLength={500} multiline />
            <Text style={labelStyle}>Icon name</Text><TextInput value={serviceIcon} onChangeText={setServiceIcon} style={inputStyle} maxLength={80} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 }}><Text style={styles.cardTitle}>Service active</Text><Switch value={serviceActive} onValueChange={setServiceActive} trackColor={{ true: C.primary }} /></View>
            <AppButton label={newServiceMode ? "Create service" : "Save service"} icon="save-outline" loading={busy} disabled={busy} onPress={() => { void saveService(); }} />
          </View> : null}
        </> : null}
        {section === "areas" ? <>
          <View style={sectionCard}><Text style={styles.sectionTitle}>Service areas</Text>{overview.areas.map((item) => <Pressable key={item.id} onPress={() => setAreaId(item.id)} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, flexDirection: "row", justifyContent: "space-between" }}><View><Text style={{ color: C.ink, fontWeight: "700" }}>{item.name}</Text><Text style={styles.smallMuted}>{item.active ? "Available" : "Inactive"}</Text></View><Ionicons name={areaId === item.id ? "radio-button-on" : "radio-button-off"} size={20} color={C.primary} /></Pressable>)}
          </View>
          <View style={sectionCard}><Text style={styles.sectionTitle}>{areaId ? "Edit service area" : "Add service area"}</Text><TextInput value={areaName} onChangeText={setAreaName} placeholder="Neighbourhood name" placeholderTextColor={C.subtle} style={inputStyle} /><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 }}><Text style={styles.cardTitle}>Area active</Text><Switch value={areaActive} onValueChange={setAreaActive} trackColor={{ true: C.primary }} /></View><AppButton label="Save area" icon="save-outline" loading={busy} disabled={busy} onPress={() => { void saveArea(); }} /><AppButton label="Clear form / add new area" variant="secondary" onPress={() => { setAreaId(null); setAreaName(""); setAreaActive(true); }} /></View>
        </> : null}
        {section === "quotes" ? <>
          <View style={sectionCard}><Text style={styles.sectionTitle}>Fixed catalogue prices</Text><Text style={styles.cardSub}>Set a fixed amount only for predictable services. Enter the final amount in major currency units; the app stores it in minor units.</Text>
            <Text style={labelStyle}>Service</Text><Text style={styles.cardTitle}>{selectedService?.name ?? "Choose a service in the Services tab"}</Text>
            <Text style={labelStyle}>Price</Text><TextInput value={fixedPrice} onChangeText={setFixedPrice} keyboardType="decimal-pad" placeholder="e.g. 2500.00" placeholderTextColor={C.subtle} style={inputStyle} />
            <Text style={labelStyle}>Currency code</Text><TextInput value={priceCurrency} onChangeText={setPriceCurrency} autoCapitalize="characters" placeholder="Three-letter ISO code (e.g. NGN)" placeholderTextColor={C.subtle} style={inputStyle} maxLength={3} />
            {currentPrice ? <Text style={styles.smallMuted}>Current price: {currentPrice.currency} {(currentPrice.amount_minor / 100).toFixed(2)}</Text> : <Text style={styles.smallMuted}>No active fixed price for this service.</Text>}
            <AppButton label="Save fixed price" icon="pricetag-outline" loading={busy} disabled={busy || !selectedService} onPress={() => { void savePrice(); }} />
            {currentPrice ? <AppButton label="Remove fixed price" variant="secondary" disabled={busy} onPress={() => { void clearPrice(); }} /> : null}
          </View>
          <View style={sectionCard}><Text style={styles.sectionTitle}>Create a customer estimate</Text><Text style={styles.cardSub}>For variable work, itemise the estimate. It is not payable until the customer approves it.</Text>
            <Text style={labelStyle}>Unpaid matching request</Text>
            {overview.requests.length ? overview.requests.map((item) => <Pressable key={item.id} onPress={() => setQuoteRequestId(item.id)} style={{ paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.line, flexDirection: "row", justifyContent: "space-between" }}><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{item.services?.name ?? item.service_id} · {item.task_title}</Text><Text style={styles.smallMuted}>{item.id.slice(0, 8)} · {item.areas?.name ?? "Area pending"}</Text></View><Ionicons name={quoteRequestId === item.id ? "radio-button-on" : "radio-button-off"} size={20} color={C.primary} /></Pressable>) : <Text style={styles.smallMuted}>No unpaid matching requests are waiting for estimates.</Text>}
            <Text style={labelStyle}>Scope and work description</Text><TextInput value={quoteScope} onChangeText={setQuoteScope} multiline placeholder="Describe exactly what is included and excluded..." placeholderTextColor={C.subtle} style={[inputStyle, { minHeight: 88, textAlignVertical: "top" }]} />
            <Text style={labelStyle}>Labour amount</Text><TextInput value={quoteLabour} onChangeText={setQuoteLabour} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={C.subtle} style={inputStyle} />
            <Text style={labelStyle}>Materials amount</Text><TextInput value={quoteMaterials} onChangeText={setQuoteMaterials} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={C.subtle} style={inputStyle} />
            <Text style={labelStyle}>Transport amount</Text><TextInput value={quoteTransport} onChangeText={setQuoteTransport} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={C.subtle} style={inputStyle} />
            <Text style={labelStyle}>Platform fee</Text><TextInput value={quoteFee} onChangeText={setQuoteFee} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={C.subtle} style={inputStyle} />
            <Text style={labelStyle}>Currency code</Text><TextInput value={quoteCurrency} onChangeText={setQuoteCurrency} autoCapitalize="characters" maxLength={3} placeholder="Three-letter ISO code (e.g. NGN)" placeholderTextColor={C.subtle} style={inputStyle} />
            <Text style={styles.smallMuted}>The estimate expires after 24 hours. The exact same total is locked to the request when the customer approves it.</Text>
            <AppButton label="Send estimate for customer approval" icon="send-outline" loading={busy} disabled={busy || !selectedRequest} onPress={() => { void createQuote(); }} />
          </View>
          <View style={sectionCard}><Text style={styles.sectionTitle}>Pending customer approvals</Text>{overview.pending_quotes.length ? overview.pending_quotes.map((item) => <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 10 }}><Text style={styles.cardTitle}>{item.currency} {(item.total_minor / 100).toFixed(2)}</Text><Text style={styles.smallMuted}>{item.scope_description}</Text><Text style={styles.smallMuted}>Request {item.request_id.slice(0, 8)} · expires {new Date(item.expires_at).toLocaleString()}</Text></View>) : <Text style={styles.smallMuted}>No quotes are currently waiting for customer approval.</Text>}</View>
        </> : null}
        {section === "support" ? <View style={sectionCard}><Text style={styles.sectionTitle}>Customer support inbox</Text>
          {supportQueue?.support_cases.length ? supportQueue.support_cases.map((item) => <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, marginTop: 8, gap: 7 }}>
            <Text style={styles.cardTitle}>{item.category.replaceAll("_", " ")} · {item.priority.toUpperCase()}</Text><Text style={styles.smallMuted}>Case {item.id.slice(0, 8)} · {item.status.replaceAll("_", " ")}</Text>
            {supportQueue.support_messages.filter((message) => message.case_id === item.id).map((message: AdminSupportMessage) => <View key={message.id} style={{ backgroundColor: C.surfaceMuted, borderRadius: 10, padding: 10 }}><Text style={styles.smallMuted}>{message.author_id === item.customer_id ? "Customer" : "Support"} · {new Date(message.created_at).toLocaleString()}</Text><Text style={styles.cardSub}>{message.body}</Text></View>)}
            {!["resolved", "closed"].includes(item.status) ? <><TextInput value={replies[item.id] ?? ""} onChangeText={(value) => setReplies((previous) => ({ ...previous, [item.id]: value }))} placeholder="Write a reply to the customer..." placeholderTextColor={C.subtle} multiline style={[inputStyle, { minHeight: 65, textAlignVertical: "top" }]} /><AppButton label="Send reply" icon="send-outline" compact loading={busy} disabled={busy || !(replies[item.id] ?? "").trim()} onPress={() => { void sendReply(item.id); }} /><AppButton label="Mark resolved" icon="checkmark-done-outline" compact variant="secondary" disabled={busy} onPress={() => { void closeCase(item.id); }} /></> : null}
          </View>) : <Text style={styles.smallMuted}>No support cases are available to this account.</Text>}
        </View> : null}
        {section === "settings" ? <View style={sectionCard}><Text style={styles.sectionTitle}>Official customer support phone</Text><Text style={styles.cardSub}>This number appears behind the Call Support action in customer and helper Help Centre screens. Use the official number in international E.164 format.</Text><TextInput value={supportPhone} onChangeText={setSupportPhone} keyboardType="phone-pad" placeholder="+234..." placeholderTextColor={C.subtle} style={inputStyle} /><Text style={styles.smallMuted}>{overview.support_contact?.phone_e164 ? `Current number: ${overview.support_contact.phone_e164}` : "No official support number is configured yet. Call Support will offer the in-app inbox instead."}</Text><AppButton label="Save official support number" icon="call-outline" loading={busy} disabled={busy} onPress={() => { void saveSupportContact(); }} /><AppButton label="Clear phone number" icon="close-circle-outline" variant="secondary" loading={busy} disabled={busy || !overview.support_contact?.phone_e164} onPress={() => { void clearSupportPhone(); }} /></View> : null}
      </> : null}
      {loading && !overview ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading protected operations data…</Text></View> : null}
      <AppButton label="Back to verification workspace" icon="arrow-back-outline" variant="secondary" onPress={onBack} />
    </ScrollView>
  </View>;
}
