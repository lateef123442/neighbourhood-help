import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Animated, BackHandler, AppState as NativeAppState, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView,
  Share, StatusBar, StyleSheet, Switch, Text as NativeText, TextInput as NativeTextInput, View
} from "react-native";
import { useFonts } from "expo-font";
import { DMSans_400Regular } from "@expo-google-fonts/dm-sans/400Regular";
import { DMSans_500Medium } from "@expo-google-fonts/dm-sans/500Medium";
import { DMSans_600SemiBold } from "@expo-google-fonts/dm-sans/600SemiBold";
import { DMSans_700Bold } from "@expo-google-fonts/dm-sans/700Bold";
import { DMSans_800ExtraBold } from "@expo-google-fonts/dm-sans/800ExtraBold";

import * as Clipboard from "expo-clipboard";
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
  ServiceRequest, SERVICES, SERVICE_AREAS, LAUNCH_SERVICE_IDS, getLaunchServices, getLaunchServiceGroups, HelperEvidenceStatus, applyRemoteCatalogue, customerCanCancelRequest, customerCanConfirmCompletion, helperCanReceiveRequest, helperScheduleAllowsRequest, serviceFor, statusLabel
} from "./src/native/model";
import { palette as C } from "./src/native/theme";
import { getBackendSnapshot, getCurrentAuthProfile, backendErrorMessage, isBackendNetworkError, signInCustomer, signInWithGoogle, signOutCustomer, signUpCustomer, requestPasswordReset, updateMyPassword, handleAuthRedirect, createServiceRequest, getCustomerRequests, cancelCustomerRequest, getRequestPriceNegotiation, sendPriceCounterOffer, acceptNegotiatedPrice, getMyRequestChats, getRequestChat, sendRequestChatMessage, subscribeToRequestChatMessages, getMyHelperApplication, submitHelperApplication, updateApprovedHelperProfile, getMyHelperEvidence, uploadHelperEvidence, getHelperWork, setHelperAvailability, sendHelperLocationHeartbeat, startRequestLocationSharing, publishRequestLocation, stopRequestLocationSharing, getRequestLiveLocation, respondToHelperOffer, updateHelperJobStatus, confirmHelperJobCompletion, issueCustomerCompletionCode, getVerificationReviewQueue, getReviewerEvidenceLink, decideHelperApplication, getMyNotifications, markNotificationRead, markAllNotificationsRead, subscribeToMyNotifications, registerExpoPushToken, unregisterExpoPushToken, getHelperAvailabilitySchedule, saveHelperAvailabilitySchedule, getMyCustomerWorkflows, getPublicHelperProfile, saveMyCustomerAddress, setMyCustomerAddressDefault, deleteMyCustomerAddress, updateMyCustomerProfile, createCustomerReview, createCustomerSupportCase, sendCustomerSupportMessage, getMyHelperSupport, createHelperSupportCase, sendHelperSupportMessage, saveCustomerRoutine, setCustomerRoutineStatus, updateCustomerNotificationPreferences, getMyPrivacyRequests, requestMyDataExport, requestMyAccountDeletion, cancelMyPrivacyRequest, getPaystackQuote, createPaystackCheckout, verifyPaystackPayment, getHelperPayoutWallet, getHelperPayoutBanks, resolveHelperPayoutBankAccount, saveHelperPayoutBankAccount, withdrawHelperPayout, getSupportContact, getAdminOverview, getAdminSupportQueue, saveAdminService, saveAdminArea, setAdminFixedPrice, clearAdminFixedPrice, setAdminSupportPhone, createAdminServiceQuote, replyAdminSupportCase, closeAdminSupportCase, respondToServiceQuote } from "./src/native/api";
import { EntryFlow, HelperApplicationStatusScreen } from "./src/native/EntryFlow";
import type { CustomerEntryProfile, HelperApplicationDraft } from "./src/native/EntryFlow";
import type { RemoteHelperWork, RemoteHelperOffer, RemoteHelperJob, RemotePriceNegotiation, RemoteRequestChat, RemoteRequestChatMessage, HelperJobStage, RemoteReviewQueue, RemoteReviewEvidence, RemoteNotification, RemoteSupportMessage, RemoteHelperSupportData, RemotePrivacyRequest, RemoteCustomerAddress, RemoteServiceArea, RemotePublicHelperProfile, PaystackCheckout, PaystackQuote, AdminOverview, AdminSupportQueue, AdminSupportMessage, HelperPayoutWallet, HelperPayoutBank } from "./src/native/api";

let gpsPositionRequest: Promise<Location.LocationObject> | null = null;

function requestDeviceGpsPosition(): Promise<Location.LocationObject> {
  if (gpsPositionRequest) return gpsPositionRequest;
  gpsPositionRequest = (async () => {
    let servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled && Platform.OS === "android") {
      try { await Location.enableNetworkProviderAsync(); } catch { /* The customer can still enable GPS from the system settings prompt. */ }
      servicesEnabled = await Location.hasServicesEnabledAsync();
    }
    if (!servicesEnabled) throw new Error("Turn on Location Services to find nearby helpers. You can enable GPS from the next settings prompt.");
    let permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== "granted") permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") throw new Error("Location permission is needed. Choose Allow while using the app in your phone's permission prompt or app settings.");
    const stillEnabled = await Location.hasServicesEnabledAsync();
    if (!stillEnabled) throw new Error("Your phone's GPS is off. Turn on Location Services and try again.");
    return Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  })().finally(() => { gpsPositionRequest = null; });
  return gpsPositionRequest;
}

function openPhoneLocationSettings() {
  if (Platform.OS === "android") {
    void Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS").catch(() => {
      void Linking.openSettings().catch(() => undefined);
    });
    return;
  }
  void Linking.openSettings().catch(() => undefined);
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

type TabId = "home" | "requests" | "routines" | "inbox" | "jobs" | "earnings" | "you";
type ViewId = TabId | "all-services" | "compose" | "routine-compose" | "request-detail" | "request-chat" | "notifications" | "addresses" | "profile-edit" | "helper-profile-edit" | "notification-settings" | "application-status" | "helper-application-edit" | "review-compose" | "helper-public-profile" | "issue-report" | "trust-safety" | "operations-preview" | "operations-dashboard" | "privacy-data" | "helper-schedule" | "payments" | "earnings" | "help-centre" | "helper-support" | "password-reset" | "admin-services";
const STORAGE_KEY = "neighbourhood-help-native-demo-v1";
const CURRENT_HELPER_ID = "helper-kemi";


function mapRemoteHelperApplication(remote: {
  full_name: string; phone_e164: string; whatsapp_e164?: string | null; specialty?: string | null;
  services: string[]; areas: string[]; availability_preference: boolean;
  submitted_at?: string | null; status: string;
  manual_nin_status?: string | null; review_due_at?: string | null; reviewer_note?: string | null;
}, email: string, evidence: HelperEvidenceStatus[] = []): HelperApplicationDraft {
  return {
    fullName: remote.full_name, specialty: remote.specialty ?? "Home and errands helper", email, phone: remote.phone_e164,
    whatsappPhone: remote.whatsapp_e164 ?? remote.phone_e164,
    manualNinStatus: remote.manual_nin_status ?? "pending",
    reviewDueAt: remote.review_due_at ?? null,
    reviewerNote: remote.reviewer_note ?? null,
    services: remote.services ?? [], areas: remote.areas ?? [],
    available: remote.availability_preference, verificationConsent: true,
    status: "pending", submittedAt: remote.submitted_at ?? new Date().toISOString(),
    remoteStatus: remote.status, evidenceStatus: evidence,
  };
}

function dmSansFamily(weight: unknown, existing?: string): string {
  if (existing) return existing;
  const value = String(weight ?? "400");
  if (value === "800" || value === "900") return "DMSans_800ExtraBold";
  if (value === "700" || value === "bold") return "DMSans_700Bold";
  if (value === "600") return "DMSans_600SemiBold";
  if (value === "500") return "DMSans_500Medium";
  return "DMSans_400Regular";
}
function Text(props: React.ComponentProps<typeof NativeText>) {
  const flat = StyleSheet.flatten(props.style) ?? {};
  const needsReadableSize = typeof flat.fontSize === "number" && flat.fontSize < 11;
  const readableTextStyle = needsReadableSize
    ? { fontSize: 11, ...(typeof flat.lineHeight === "number" && flat.lineHeight < 15 ? { lineHeight: 15 } : {}) }
    : {};
  return <NativeText {...props} style={[props.style, readableTextStyle, { fontFamily: dmSansFamily(flat.fontWeight, flat.fontFamily) }]} />;
}
function TextInput(props: React.ComponentProps<typeof NativeTextInput>) {
  const flat = StyleSheet.flatten(props.style) ?? {};
  const needsReadableSize = typeof flat.fontSize === "number" && flat.fontSize < 11;
  const readableTextStyle = needsReadableSize ? { fontSize: 11 } : {};
  return <NativeTextInput {...props} style={[props.style, readableTextStyle, { fontFamily: dmSansFamily(flat.fontWeight, flat.fontFamily) }]} />;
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
const SERVICE_ICON_TONES: Record<string, { background: string; foreground: string }> = {
  gas: { background: "#FCEBDD", foreground: "#CF682F" },
  water: { background: "#E8F2FD", foreground: "#3477CF" },
  market: { background: "#FCEEDF", foreground: "#B96B2D" },
  waste: { background: "#E6F3EC", foreground: "#28785A" },
  laundry: { background: "#F0EBFA", foreground: "#7657B8" },
  cleaning: { background: "#F9EAF0", foreground: "#C65D87" },
  electrical: { background: "#FFF2D8", foreground: "#BE861D" },
  plumbing: { background: "#E8F2F7", foreground: "#397FA2" },
  parcel: { background: "#E8F4ED", foreground: "#3E8061" },
  moving: { background: "#EDF3E6", foreground: "#68834D" },
};

function ServiceIcon({ service, size = 23 }: { service: Service; size?: number }) {
  const tone = SERVICE_ICON_TONES[service.id.toLowerCase()] ?? {
    background: C.primarySoft,
    foreground: C.primary,
  };
  return (
    <View style={[styles.serviceIconWrap, { backgroundColor: tone.background }]}>
      <Ionicons name={service.icon as keyof typeof Ionicons.glyphMap} size={size} color={tone.foreground} />
    </View>
  );
}
function formatNaira(amountMinor: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(amountMinor / 100);
}
function servicePriceLabel(_service: Service): string { return "Set your own budget"; }
const QUOTE_FIRST_SERVICE_IDS = new Set(["electrical", "plumbing", "moving"]);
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
function displayRequestTitle(request: ServiceRequest): string {
  const service = serviceFor(request.serviceId).shortName;
  const title = (request.taskTitle ?? "").trim();
  const internalId = /^[0-9a-f-]{20,}$/i.test(title) || /^NH[-_]/i.test(title);
  if (!title || title.includes("@") || internalId || title.toLowerCase() === service.toLowerCase()) return service;
  return title.toLowerCase().includes(service.toLowerCase()) ? title : service + " · " + title;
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

function splitRequestDetails(description: string): { serviceDetails: string; accessDetails: string } {
  const value = description.trim();
  const lower = value.toLowerCase();
  const accessIndex = lower.indexOf("access details:");
  const pickupIndex = lower.indexOf("pickup window:");
  const endCandidates = [accessIndex, pickupIndex].filter((index) => index >= 0);
  const serviceEnd = endCandidates.length ? Math.min(...endCandidates) : value.length;
  const serviceDetails = value.slice(0, serviceEnd).trim().replace(/[.\s]+$/, "");
  let accessDetails = "";
  if (accessIndex >= 0) {
    const start = accessIndex + "access details:".length;
    const end = pickupIndex > accessIndex ? pickupIndex : value.length;
    accessDetails = value.slice(start, end).trim().replace(/[.\s]+$/, "");
  }
  return { serviceDetails, accessDetails };
}

function LiveHelperWorkspaceScreen(props: {
  section: "all" | "offers" | "jobs";
  work: RemoteHelperWork;
  helperName?: string;
  focusRequestId?: string | null;
  onRefresh: () => void;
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
    catch (error) { Alert.alert("Action not completed", backendErrorMessage(error, "Please try again.")); }
    finally { pendingActionRef.current = false; setPendingAction(null); }
  };
  const { work, section } = props;
  const orderedOffers = props.focusRequestId
    ? [...work.offers].sort((a, b) => Number(b.request_id === props.focusRequestId) - Number(a.request_id === props.focusRequestId))
    : work.offers;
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
        <View style={{ flex: 1 }}><Text style={styles.helperStatusTitle}>{work.availability_state === "busy" ? "You're at capacity" : "You're available"}</Text><Text style={styles.helperStatusSub}>{work.availability_state === "busy" ? "You have reached your active job limit. New offers resume when you have capacity." : "Your approved services and neighbourhood are active. Matching requests will appear here."}</Text></View>
      </View>
      <View style={styles.helperStats}>
        <View><Text style={styles.helperStatValue}>{work.offers.length}</Text><Text style={styles.helperStatLabel}>Available requests</Text></View><View style={styles.statDivider} />
        <View><Text style={styles.helperStatValue}>{work.jobs.length}</Text><Text style={styles.helperStatLabel}>Active jobs</Text></View>
      </View>
    </View>
    {showOffers ? <>
      <SectionHeading title="Available requests" />
      {orderedOffers.length ? orderedOffers.map((offer) => {
        const requestDetails = splitRequestDetails(offer.description);
        const isFocusedOffer = offer.request_id === props.focusRequestId;
        return <View key={offer.offer_id} style={[styles.requestCard, isFocusedOffer && { borderColor: C.primary, borderWidth: 2 }]}>
        <View style={styles.requestCardTop}><ServiceIcon service={serviceFor(offer.service_id)} size={21} /><Text style={styles.smallMuted}>Expires {new Date(offer.expires_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</Text></View>
        {isFocusedOffer ? <Text style={{ color: C.primary, fontSize: 10, fontWeight: "800", letterSpacing: 0.7 }}>OPENED FROM NOTIFICATION</Text> : null}
        <Text style={styles.cardTitle}>{offer.task_title}</Text><Text style={styles.cardSub}>{offerLabel(offer)}</Text>{requestDetails.serviceDetails ? <Text style={styles.cardSub}>{requestDetails.serviceDetails}</Text> : null}
        {requestDetails.accessDetails ? <View style={{ marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: C.primarySoft, gap: 5 }}>
          <Text style={styles.smallMuted}>ACCESS INSTRUCTIONS</Text>
          <Text style={styles.cardSub}>{requestDetails.accessDetails}</Text>
        </View> : null}
        <Text style={styles.smallMuted}>{offer.preferred_window}{offer.scheduled_at ? ` · ${new Date(offer.scheduled_at).toLocaleString()}` : ""}</Text>
        <AppButton label="Chat with customer" icon="chatbubble-ellipses-outline" variant="secondary" compact onPress={() => props.onOpenChat(offer.offer_id)} />
        <View style={{ marginTop: 12, padding: 13, borderRadius: 14, backgroundColor: C.primarySoft, gap: 5 }}>
          {offer.current_offer_minor == null && offer.customer_budget_minor == null ? <>
            <Text style={styles.sectionTitle}>Quote requested — no opening amount</Text>
            <Text style={styles.formFootnote}>Review the job details, then send your price in the private chat. The customer must agree before the job is assigned.</Text>
          </> : <>
            <Text style={styles.sectionTitle}>{offer.current_offer_by === "helper" ? "Your counteroffer" : "Customer's opening offer"}</Text>
            <Text style={{ color: C.primary, fontSize: 22, fontWeight: "800" }}>{formatNaira(offer.current_offer_minor ?? offer.customer_budget_minor ?? 0)}</Text>
            {offer.current_offer_message ? <Text style={styles.cardSub}>{offer.current_offer_message}</Text> : null}
            {offer.current_offer_by === "helper" ? <Text style={styles.formFootnote}>Your price has been sent. The customer must accept or send a counteroffer.</Text> : <Text style={styles.formFootnote}>Discuss the job and submit your price in the private chat. The customer decides whether to accept.</Text>}
          </>}
        </View>
        <Text style={styles.formFootnote}>{offer.current_offer_by === "helper" ? "Your counteroffer is waiting for the customer." : "Discuss the job and send a different price in the private chat."}</Text>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
          <View style={{ flex: 1 }}><AppButton label="Decline" variant="secondary" loading={pendingAction === `offer:${offer.offer_id}:decline`} disabled={pendingAction !== null} onPress={() => { void runAction(`offer:${offer.offer_id}:decline`, () => props.onRespond(offer.offer_id, false)); }} /></View>
          <View style={{ flex: 1 }}><AppButton label="Open chat" icon="chatbubble-ellipses-outline" loading={pendingAction === `offer:${offer.offer_id}:chat`} disabled={pendingAction !== null} onPress={() => { props.onOpenChat(offer.offer_id); }} /></View>
        </View>
        <Text style={styles.formFootnote}>The exact service address is shared only after both sides agree on the price and the job is assigned.</Text>
      </View>;
      }) : <EmptyState icon="mail-open-outline" title="No available requests right now" detail="New nearby requests will appear here when your approved services, location and capacity match." />}
    </> : null}
    {showJobs ? <>
      <SectionHeading title="Assigned jobs" />
      {work.jobs.length ? work.jobs.map((job) => {
        const next = nextStage(job.status);
        const requestDetails = splitRequestDetails(job.description);
        return <View key={job.assignment_id} style={styles.requestCard}>
          <View style={styles.requestCardTop}><ServiceIcon service={serviceFor(job.service_id)} size={21} /><Text style={styles.smallMuted}>{job.status.replaceAll("_", " ").toUpperCase()}</Text></View>
          <Text style={styles.cardTitle}>{job.task_title}</Text><Text style={styles.cardSub}>{job.service_name} · {job.area}</Text>{job.agreed_price_minor != null ? <View style={{ padding: 11, borderRadius: 12, backgroundColor: C.primarySoft, marginVertical: 7 }}><Text style={styles.smallMuted}>AGREED SERVICE PRICE</Text><Text style={{ fontSize: 19, fontWeight: "800", color: C.primary }}>{formatNaira(job.agreed_price_minor)}</Text></View> : null}<Text style={styles.cardSub}>{job.address_snapshot.address ?? "Customer address unavailable"}</Text>
          {job.address_snapshot.address ? <AppButton label="Directions to customer" icon="navigate-outline" variant="secondary" compact onPress={() => { const destination = job.address_snapshot.address?.trim(); if (!destination) return; void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`).catch(() => Alert.alert("Directions unavailable", "Your phone could not open a maps app. You can use the address shown above.")); }} /> : null}
          {job.customer_name ? <View style={{ marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: C.surfaceMuted, gap: 5 }}>
            <Text style={styles.sectionTitle}>Customer contact</Text>
            <Text style={styles.cardTitle}>{job.customer_name}</Text>
            {job.customer_phone ? <AppButton label="Call customer" icon="call-outline" compact variant="secondary" onPress={() => { void Linking.openURL("tel:" + job.customer_phone).catch(() => Alert.alert("Call unavailable", "Your phone could not open the dialler.")); }} /> : <Text style={styles.smallMuted}>No phone number was provided by the customer.</Text>}
          </View> : null}
          {requestDetails.serviceDetails ? <Text style={styles.cardSub}>{requestDetails.serviceDetails}</Text> : null}
          {requestDetails.accessDetails ? <View style={{ marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: C.primarySoft, gap: 5 }}>
            <Text style={styles.smallMuted}>ACCESS INSTRUCTIONS</Text>
            <Text style={styles.cardSub}>{requestDetails.accessDetails}</Text>
          </View> : null}
          <Text style={styles.smallMuted}>{job.preferred_window}{job.scheduled_at ? ` · ${new Date(job.scheduled_at).toLocaleString()}` : ""}</Text>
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

function OperationsReviewDashboardScreen(props: {
  queue: RemoteReviewQueue | null;
  loading: boolean;
  error: string;
  onBack: () => void;
  onRefresh: () => void;
  onOpenEvidence: (evidenceId: string) => void;
  onDecideApplication: (applicationId: string, decision: "approved" | "rejected" | "more_information_required") => void;
  onOpenAdmin: () => void;
}) {
  const applications = props.queue?.applications ?? [];
  return <View style={styles.flex}>
    <BackHeader title="Verification operations" onBack={props.onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.opsPreviewBanner}>
        <View style={styles.opsPreviewTag}><Ionicons name="shield-checkmark-outline" size={13} color="#FFFFFF" /><Text style={styles.opsPreviewTagText}>ROLE-PROTECTED WORKSPACE</Text></View>
        <Text style={styles.opsPreviewTitle}>Manual helper review</Text>
        <Text style={styles.opsPreviewSub}>Open the NIN-card image and optional supporting image, then approve or reject the application. Applicants upload images only; they do not type their NIN.</Text>
      </View>
      <AppButton label="Open service & support administration" icon="settings-outline" variant="secondary" onPress={props.onOpenAdmin} />
      <AppButton label="Refresh review queue" icon="refresh-outline" variant="secondary" loading={props.loading} onPress={props.onRefresh} />
      {props.error ? <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.danger} /><Text style={styles.noticeText}>{props.error}</Text></View> : null}
      {props.queue ? <View style={styles.infoStrip}><Ionicons name="time-outline" size={17} color={C.primary} /><Text style={styles.infoStripText}>{applications.length} applications waiting · refreshed {new Date(props.queue.generated_at).toLocaleTimeString()}</Text></View> : null}
      {props.loading && !props.queue ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading protected review queue…</Text></View> : null}
      {!props.loading && !props.error && props.queue && !applications.length ? <EmptyState icon="checkmark-done-outline" title="No applications awaiting review" detail="New helper applications will appear here after secure submission." /> : null}
      {applications.map((application) => {
        const evidence = application.evidence ?? [];
        const ninImages = evidence.filter((item) => item.kind === "identity_front");
        const extraDocuments = evidence.filter((item) => item.kind === "identity_back");
        const imageUploaded = ninImages.some((item) => item.review_state !== "rejected");
        const canApprove = imageUploaded;
        const renderEvidence = (item: RemoteReviewEvidence, title: string, required: boolean) => {
          const pending = item.review_state === "pending";
          return <View key={item.id} style={styles.opsEvidenceRow}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.cardTitle}>{title} {required ? "· required" : "· optional"}</Text>
              <Text style={styles.smallMuted}>{item.mime_type.toUpperCase()} · {(item.byte_size / 1024).toFixed(0)} KB</Text>
              <Text style={styles.smallMuted}>{item.review_state === "accepted" ? "Reviewed with application" : item.review_state === "rejected" ? "Not accepted" : "Uploaded · awaiting admin review"}</Text>
            </View>
            {pending ? <AppButton label="Open private image" compact variant="secondary" onPress={() => props.onOpenEvidence(item.id)} /> : <Text style={styles.smallMuted}>Decision recorded</Text>}
          </View>;
        };
        return <View key={application.id} style={styles.opsSectionCard}>
          <Text style={styles.opsCardTitle}>{application.full_name}</Text>
          <Text style={styles.opsCardDetail}>{application.email}</Text>
          <Text style={styles.opsCardDetail}>Phone: {application.phone_e164 || "Not supplied"}</Text>
          <Text style={styles.opsCardDetail}>Status: {application.status.replaceAll("_", " ")} · {application.availability_preference ? "Available" : "Not currently available"}</Text>
          <Text style={styles.opsCardDetail}>Services: {application.services.map((item) => item.name).join(" · ") || "None"}</Text>
          <Text style={styles.opsCardDetail}>Areas: {application.areas.join(" · ") || "None"}</Text>
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 10 }} />
          <Text style={styles.sectionTitle}>NIN card / slip image</Text>
          {ninImages.length ? ninImages.map((item) => renderEvidence(item, "NIN card image", true)) : <Text style={styles.formFootnote}>Required image has not been uploaded.</Text>}
          <Text style={styles.smallMuted}>Open the uploaded private image, then make one decision on the application. The supporting image is optional.</Text>
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 10 }} />
          <Text style={styles.sectionTitle}>Additional document</Text>
          {extraDocuments.length ? extraDocuments.map((item) => renderEvidence(item, "Supporting document", false)) : <Text style={styles.smallMuted}>No additional document uploaded · optional.</Text>}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}><AppButton label="More info" compact variant="secondary" onPress={() => props.onDecideApplication(application.id, "more_information_required")} /></View>
            <View style={{ flex: 1 }}><AppButton label="Reject" compact variant="danger" onPress={() => props.onDecideApplication(application.id, "rejected")} /></View>
            <View style={{ flex: 1 }}><AppButton label="Approve" compact disabled={!canApprove} onPress={() => props.onDecideApplication(application.id, "approved")} /></View>
          </View>
          {!imageUploaded
            ? <Text style={styles.formFootnote}>Upload the required NIN-card image before an admin can approve this application. The supporting image is optional.</Text>
            : <Text style={styles.formFootnote}>The NIN-card image is available for review. You can now approve or reject this application.</Text>}
        </View>;
      })}
    </ScrollView>
  </View>;
}


function PasswordResetScreen(props: { onSubmit: (password: string) => Promise<void>; onCancel: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (password.length < 10) { Alert.alert("Password too short", "Use at least 10 characters."); return; }
    if (password !== confirm) { Alert.alert("Passwords do not match", "Enter the same password in both fields."); return; }
    if (saving) return;
    setSaving(true);
    try { await props.onSubmit(password); }
    catch (error) { Alert.alert("Password not updated", backendErrorMessage(error, "Request a new reset link and try again.")); }
    finally { setSaving(false); }
  };
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Set a new password" onBack={props.onCancel} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.subPageContent}>
      <View style={styles.emptyIcon}><Ionicons name="lock-closed-outline" size={26} color={C.primary} /></View>
      <Text style={styles.formTitle}>Choose a new password.</Text>
      <Text style={styles.formSubtitle}>Use at least 10 characters. You’ll use it the next time you sign in.</Text>
      <Text style={styles.inputLabel}>New password</Text>
      <TextInput accessibilityLabel="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" style={styles.textInput} placeholder="At least 10 characters" placeholderTextColor={C.subtle} />
      <Text style={styles.inputLabel}>Confirm new password</Text>
      <TextInput accessibilityLabel="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" style={styles.textInput} placeholder="Enter it again" placeholderTextColor={C.subtle} />
      <AppButton label={saving ? "Updating password…" : "Update password"} icon="checkmark" loading={saving} disabled={saving} onPress={() => { void submit(); }} />
    </ScrollView>
  </KeyboardAvoidingView>;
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
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [trackingRequestId, setTrackingRequestId] = useState<string | null>(null);
  const screenOpacity = useRef(new Animated.Value(1)).current;
  const screenTranslate = useRef(new Animated.Value(0)).current;
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);
  const [reviewingRequest, setReviewingRequest] = useState<ServiceRequest | null>(null);
  const [customerWorkflowsLoaded, setCustomerWorkflowsLoaded] = useState(false);
  const reviewAutoPromptedRef = useRef<Set<string>>(new Set());
  const [publicHelperProfile, setPublicHelperProfile] = useState<RemotePublicHelperProfile | null>(null);
  const [publicHelperProfileLoading, setPublicHelperProfileLoading] = useState(false);
  const [reportingRequest, setReportingRequest] = useState<ServiceRequest | null>(null);
  const [operationsSection, setOperationsSection] = useState<"overview" | "requests" | "helpers" | "issues">("overview");
  const [requestFilter, setRequestFilter] = useState<"active" | "completed" | "cancelled">("active");
  const [activitySection, setActivitySection] = useState<"requests" | "routines">("requests");
  const [serviceSearch, setServiceSearch] = useState("");
  const [catalogueQuery, setCatalogueQuery] = useState("");
  const [catalogueCategory, setCatalogueCategory] = useState<"All" | "Home" | "Repairs" | "Errands">("All");
  const [routineHintDismissed, setRoutineHintDismissed] = useState(false);
  const [remoteHelperWork, setRemoteHelperWork] = useState<RemoteHelperWork | null>(null);
  const [focusedHelperOfferRequestId, setFocusedHelperOfferRequestId] = useState<string | null>(null);
  const [priceNegotiations, setPriceNegotiations] = useState<Record<string, RemotePriceNegotiation>>({});
  const [priceNegotiationLoading, setPriceNegotiationLoading] = useState(false);
  const [requestChats, setRequestChats] = useState<RemoteRequestChat[]>([]);
  const [requestChatsLoading, setRequestChatsLoading] = useState(false);
  const [activeRequestChat, setActiveRequestChat] = useState<RemoteRequestChat | null>(null);
  const [requestChatReturnView, setRequestChatReturnView] = useState<ViewId>("inbox");
  const [activeRequestChatMessages, setActiveRequestChatMessages] = useState<RemoteRequestChatMessage[]>([]);
  const [requestChatLoading, setRequestChatLoading] = useState(false);
  const [requestChatSending, setRequestChatSending] = useState(false);
  const [helperSessionStatus, setHelperSessionStatus] = useState<"unknown" | "signed_out" | "loading" | "ready" | "blocked" | "offline">("unknown");
  const helperAutoEnableRef = useRef(false);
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
  const [helperAccountLocked, setHelperAccountLocked] = useState(false);
  const [customerAddressRecords, setCustomerAddressRecords] = useState<RemoteCustomerAddress[]>([]);
  const [customerServiceAreas, setCustomerServiceAreas] = useState<RemoteServiceArea[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const expoPushTokenRef = useRef<string | null>(null);
  const handledPushResponseRef = useRef<string | null>(null);
  const startupGpsPromptRef = useRef(false);

  useEffect(() => {
    if (startupGpsPromptRef.current) return;
    startupGpsPromptRef.current = true;
    let cancelled = false;
    const checkGpsOnLaunch = async () => {
      try {
        await requestDeviceGpsPosition();
      } catch (error) {
        if (cancelled) return;
        const message = backendErrorMessage(error, "Turn on your phone's GPS and allow location access to use nearby services.");
        Alert.alert("Turn on your location", message, [
          { text: "Not now", style: "cancel" },
          { text: "Try again", onPress: () => { void checkGpsOnLaunch(); } },
          { text: "Turn on GPS", onPress: openPhoneLocationSettings },
        ]);
      }
    };
    void checkGpsOnLaunch();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!loaded || !state.entryCompleted) return false;
      if (view === "home") {
        Alert.alert(
          "Exit Neighbourhood Help?",
          "Do you want to close the app?",
          [
            { text: "Stay", style: "cancel" },
            { text: "Exit", style: "destructive", onPress: () => BackHandler.exitApp() },
          ],
        );
        return true;
      }

      const tabViews: ViewId[] = state.mode === "customer"
        ? ["home", "requests", "routines", "inbox", "you"]
        : ["home", "routines", "jobs", "earnings", "you"];
      if (tabViews.includes(view)) {
        setView("home");
        return true;
      }

      const parentView: ViewId = view === "request-chat"
        ? requestChatReturnView
        : view === "payments" || view === "review-compose" || view === "issue-report"
          ? "request-detail"
          : view === "admin-services"
            ? "operations-dashboard"
            : returnTab !== view ? returnTab : "home";
      setView(parentView);
      return true;
    });

    return () => subscription.remove();
  }, [loaded, state.entryCompleted, state.mode, view, returnTab, requestChatReturnView]);


  const refreshCustomerAddressState = async () => {
    const workflows = await getMyCustomerWorkflows();
    const records = workflows.saved_addresses ?? [];
    setCustomerAddressRecords(records);
    setCustomerServiceAreas(workflows.service_areas ?? []);
    setState((previous) => ({
      ...previous,
      savedAddresses: records.map((item) => item.address_line),
      customerName: workflows.customer_profile?.display_name || previous.customerName,
      phone: workflows.customer_profile?.phone_e164 ?? previous.phone,
    }));
  };
  const persistCustomerAddress = async (input: {
    addressId?: string | null; label?: string | null; addressLine: string; area: string;
    instructions?: string | null; isDefault?: boolean;
  }) => {
    await saveMyCustomerAddress(input);
    await refreshCustomerAddressState();
  };
  const makeCustomerAddressDefault = async (addressId: string) => {
    await setMyCustomerAddressDefault(addressId);
    await refreshCustomerAddressState();
  };
  const removeCustomerAddress = async (addressId: string) => {
    await deleteMyCustomerAddress(addressId);
    await refreshCustomerAddressState();
  };

  const currentHelper = state.helperProfile ?? HELPERS.find((item) => item.id === CURRENT_HELPER_ID) ?? HELPERS[0];
  const isApprovedHelperProfile = state.helperApplication?.remoteStatus === "approved";
  const helperProfileForEditing: Helper = isApprovedHelperProfile && state.helperApplication ? {
    ...currentHelper,
    name: state.helperApplication.fullName || currentHelper.name,
    specialty: state.helperApplication.specialty || currentHelper.specialty,
    services: state.helperApplication.services.filter((serviceId) => LAUNCH_SERVICE_IDS.has(serviceId)),
    areas: state.helperApplication.areas,
  } : currentHelper;
  const helperOnlyAccount = helperAccountLocked || state.helperApplication?.remoteStatus === "approved";
  const helperOnlyViews: ViewId[] = ["home", "jobs", "earnings", "you", "notifications", "request-chat", "request-detail", "helper-profile-edit", "application-status", "helper-application-edit", "helper-schedule", "helper-support", "trust-safety", "privacy-data", "help-centre", "password-reset"];
  const selectedRequest = state.requests.find((item) => item.id === selectedRequestId) ?? null;
  useEffect(() => {
    if (view !== "request-detail" || state.mode !== "customer" || !currentAuthUserId || !customerWorkflowsLoaded
      || !selectedRequest || selectedRequest.id.startsWith("NH-") || selectedRequest.status !== "completed" || !selectedRequest.helperId) return;
    if (state.reviews.some((review) => review.requestId === selectedRequest.id)
      || reviewAutoPromptedRef.current.has(selectedRequest.id)) return;
    reviewAutoPromptedRef.current.add(selectedRequest.id);
    setReviewingRequest(selectedRequest);
    setReturnTab("requests");
    setView("review-compose");
  }, [view, state.mode, currentAuthUserId, customerWorkflowsLoaded, selectedRequest?.id, selectedRequest?.status, selectedRequest?.helperId, state.reviews]);
  useEffect(() => {
    if (!helperOnlyAccount) return;
    if (state.mode !== "helper") setState((previous) => ({ ...previous, mode: "helper" }));
    if (!helperOnlyViews.includes(view)) setView("home");
  }, [helperOnlyAccount, state.mode, view]);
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
            restoredState = {
              ...INITIAL_STATE,
              ...restored,
              requests: (restored.requests ?? INITIAL_STATE.requests).map((request) => ({
                ...request,
                locationSharingActive: false,
              })),
            };
          } catch {
            restoredState = INITIAL_STATE;
          }
        }
      } catch {
        // Continue to the sign-in screen when local storage is unavailable.
      }

      let authProfile: Awaited<ReturnType<typeof getCurrentAuthProfile>> = null;
      try {
        authProfile = await getCurrentAuthProfile();
      } catch (error) {
        console.warn("Saved sign-in could not be restored", error);
      }

      let approvedHelperOnRestore = false;
      let helperOnlyOnRestore = authProfile?.accountType === "helper";
      if (authProfile) {
        restoredState = {
          ...restoredState,
          entryCompleted: true,
          hasLocalCustomerProfile: true,
          mode: helperOnlyOnRestore ? "helper" : "customer",
          helperApplication: null,
          ...(helperOnlyOnRestore ? { savedAddresses: [], requests: [], routines: [], reviews: [], supportCases: [], messages: [] } : {}),
          customerName: authProfile.name || restoredState.customerName,
          email: authProfile.email || restoredState.email,
          phone: authProfile.phone || restoredState.phone,
          area: authProfile.area || restoredState.area,
          savedAddresses: helperOnlyOnRestore
            ? []
            : authProfile.address && !restoredState.savedAddresses.includes(authProfile.address)
              ? [authProfile.address, ...restoredState.savedAddresses]
              : restoredState.savedAddresses,
        };
        setCurrentAuthUserId(authProfile.id);
      }

      // Show the app as soon as the local state and saved session are known.
      // Do not hold the whole first screen behind optional customer/helper data calls.
      if (mounted) {
        setState(restoredState);
        setLoaded(true);
      }
      if (!authProfile) return;

      let remoteApplication: Awaited<ReturnType<typeof getMyHelperApplication>> = null;
      try {
        remoteApplication = await getMyHelperApplication();
      } catch (error) {
        console.warn("Could not refresh helper application", error);
      }
      if (!mounted) return;

      if (remoteApplication) {
        const evidence = await getMyHelperEvidence().catch((error) => {
          console.warn("Helper verification evidence could not be refreshed", error);
          return [];
        });
        if (!mounted) return;
        const application = mapRemoteHelperApplication(remoteApplication, authProfile.email, evidence);
        const approved = remoteApplication.status === "approved";
        approvedHelperOnRestore = approved;
        helperOnlyOnRestore = helperOnlyOnRestore || approved;
        setState((previous) => ({
          ...previous,
          helperApplication: application,
          ...(approved ? { mode: "helper" as const } : {}),
          ...(helperOnlyOnRestore ? { savedAddresses: [], requests: [], routines: [], reviews: [], supportCases: [], messages: [] } : {}),
        }));
        if (approvedHelperOnRestore) {
          // Approval is an account state, not a new event on every login.
          // Open the helper workspace silently; do not show the success dialog again.
          setReturnTab("home");
          setView("home");
        } else if (helperOnlyOnRestore) {
          setReturnTab("you");
          setView("application-status");
        }
      }

      let customerRequestsPromise: ReturnType<typeof getCustomerRequests> | null = null;
      if (!helperOnlyOnRestore) {
        customerRequestsPromise = getCustomerRequests();
      }
      if (!helperOnlyOnRestore) try {
        // Customer requests and profile extras are independent; fetch them together
        // after the first screen is already visible. Helper-only accounts never
        // request or hydrate customer data.
        const [requestsResult, workflowsResult] = await Promise.allSettled([
          customerRequestsPromise ?? Promise.resolve([]),
          getMyCustomerWorkflows(),
        ]);
        if (!mounted) return;

        if (requestsResult.status === "fulfilled") {
          setState((previous) => ({
            ...previous,
            requests: requestsResult.value.map(mapRemoteCustomerRequest),
          }));
        } else {
          console.warn("Could not refresh saved customer requests", requestsResult.reason);
        }
  
        if (workflowsResult.status === "fulfilled") {
          const workflows = workflowsResult.value;
          setCustomerAddressRecords(workflows.saved_addresses ?? []);
          setCustomerServiceAreas(workflows.service_areas ?? []);
          const remoteRoutines: Routine[] = workflows.routines.map((item) => ({
            id: item.id,
            serviceId: item.service_id,
            title: item.title,
            address: item.address ?? "",
            frequency: item.frequency as Routine["frequency"],
            nextDate: new Date(item.next_run_at).toLocaleDateString("en-NG"),
            scheduledAt: item.next_run_at,
            active: item.status === "active",
          }));
          const remoteReviews: ServiceReview[] = workflows.reviews.map((item) => ({
            id: item.id,
            requestId: item.request_id,
            helperId: item.helper_id,
            rating: item.rating,
            comment: item.comment ?? "",
            submittedAt: item.created_at,
          }));
          const remoteCases: SupportCase[] = workflows.support_cases.map((item) => ({
            id: item.id,
            requestId: item.request_id ?? "",
            category: item.category,
            description: workflows.support_messages
              .filter((message) => message.case_id === item.id && message.author_id === authProfile.id)
              .map((message) => message.body)
              .join("\n"),
            status: item.status,
            createdAt: item.created_at,
          }));
          setState((previous) => ({
            ...previous,
            savedAddresses: (workflows.saved_addresses ?? []).map((item) => item.address_line),
            customerName: workflows.customer_profile?.display_name || previous.customerName,
            phone: workflows.customer_profile?.phone_e164 ?? previous.phone,
            routines: remoteRoutines,
            reviews: remoteReviews,
            supportCases: remoteCases,
            notificationPreferences: {
              requestUpdates: workflows.notification_preferences.request_updates,
              routineReminders: workflows.notification_preferences.routine_reminders,
              communityNews: workflows.notification_preferences.community_news,
              smsRequestUpdates: workflows.notification_preferences.sms_request_updates ?? false,
              smsRoutineReminders: workflows.notification_preferences.sms_routine_reminders ?? false,
            },
          }));
          setRemoteSupportMessages(workflows.support_messages);
        } else {
          console.warn("Could not refresh customer workflows", workflowsResult.reason);
        }
      } catch (error) {
        console.warn("Customer data could not be refreshed", error);
      }
    };

    void hydrate();
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (!loaded) return;
    let mounted = true;
    let unsubscribe: () => void = () => {};
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshWorkspaceFromNotification = (notification: RemoteNotification) => {
      // Request notifications are the server's realtime signal for new offers,
      // assignments, cancellations and job progress. Refresh only after a short
      // debounce so a burst of related events produces one API request.
      if (!notification.kind.startsWith("request.") && !notification.kind.startsWith("chat.")) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void (async () => {
          if (!mounted || NativeAppState.currentState !== "active") return;
          try {
            if (state.mode === "helper") {
              const work = await getHelperWork();
              if (mounted) setRemoteHelperWork(work);
            } else {
              const rows = await getCustomerRequests();
              if (!mounted) return;
              const liveRequests = rows.map(mapRemoteCustomerRequest);
              setState((previous) => ({
                ...previous,
                requests: [...liveRequests, ...previous.requests.filter((item) => !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(item.id))],
              }));
            }
          } catch (error) {
            console.warn("Realtime workspace update could not be loaded", error);
          }
        })();
      }, 250);
    };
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
          refreshWorkspaceFromNotification(notification);
        });
      } catch (error) {
        console.warn("Could not load live notifications", error);
        if (mounted) setRemoteNotifications([]);
      } finally { if (mounted) setNotificationsLoading(false); }
    };
    void connectNotifications();
    return () => {
      mounted = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, [loaded, state.entryCompleted, state.email, state.mode]);

  useEffect(() => {
    if (!loaded) return;
    let mounted = true;
    const handlePushResponse = (response: Notifications.NotificationResponse) => {
      if (!mounted) return;
      const data = response.notification.request.content.data as Record<string, unknown>;
      const responseKey = response.notification.request.identifier || `${String(data.kind ?? "notification")}:${String(data.requestId ?? "")}`;
      if (handledPushResponseRef.current === responseKey) return;
      handledPushResponseRef.current = responseKey;
      void Notifications.clearLastNotificationResponseAsync().catch((error) => {
        console.warn("The handled push response could not be cleared", error);
      });
      if (data.kind !== "request.offers_created" || typeof data.requestId !== "string") {
        setView("notifications");
        return;
      }
      const requestId = data.requestId;
      void (async () => {
        let locationMessage = "";
        try {
          // The matcher can use a recent last-known position while the app is
          // backgrounded. Refresh the device position when the helper taps the
          // alert so acceptance still uses a fresh, server-validated location.
          const position = await requestDeviceGpsPosition();
          await sendHelperLocationHeartbeat({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        } catch (error) {
          locationMessage = backendErrorMessage(error, "Turn on GPS and allow location access to confirm that this request is still near you.");
        }
        try {
          const work = await getHelperWork();
          if (!mounted) return;
          const matchingOffer = work.offers.find((offer) => offer.request_id === requestId);
          setRemoteHelperWork(work);
          setHelperSessionStatus("ready");
          setHelperSessionMessage("");
          setState((previous) => ({ ...previous, mode: "helper", entryCompleted: true, hasLocalCustomerProfile: true }));
          setFocusedHelperOfferRequestId(matchingOffer ? requestId : null);
          setReturnTab("jobs");
          setView("jobs");
          if (!matchingOffer) {
            Alert.alert("Offer no longer available", "This request may have been accepted by another helper, cancelled by the customer or reached its 24-hour expiry.");
          } else if (locationMessage) {
            Alert.alert("Refresh your location", locationMessage, [
              { text: "Not now", style: "cancel" },
              { text: "Turn on GPS", onPress: openPhoneLocationSettings },
            ]);
          }
        } catch (error) {
          if (!mounted) return;
          setView("notifications");
          Alert.alert("Offer could not be opened", backendErrorMessage(error, "Sign in with your approved helper account and try again."));
        }
      })();
    };
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(handlePushResponse);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) handlePushResponse(response);
    }).catch((error) => console.warn("The last push notification response could not be read", error));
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
            lightColor: C.primary,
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
      if (active) Alert.alert("Working hours unavailable", backendErrorMessage(error, "Your saved working hours could not be loaded."));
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
      const connectionUnavailable = isBackendNetworkError(error);
      setRemoteHelperWork(null);
      setHelperSessionStatus(connectionUnavailable ? "offline" : "blocked");
      setHelperSessionMessage(backendErrorMessage(error, connectionUnavailable
        ? "Check your internet connection and try again later."
        : "This account cannot access live helper jobs yet."));
    }
  };
  useEffect(() => {
    if (!loaded || state.mode !== "helper" || !currentAuthUserId) return;
    void refreshLiveHelperWork();
  }, [loaded, state.mode, currentAuthUserId]);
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
      Alert.alert("Price offers unavailable", backendErrorMessage(error, "Please refresh this request."));
    } finally { setPriceNegotiationLoading(false); }
  };
  const refreshRequestChats = async () => {
    setRequestChatsLoading(true);
    try { setRequestChats(await getMyRequestChats()); }
    catch (error) {
      Alert.alert("Chats unavailable", backendErrorMessage(error, "Your conversations could not be loaded."), [
        { text: "Close", style: "cancel" },
        { text: "Try again", onPress: () => { void refreshRequestChats(); } },
      ]);
    }
    finally { setRequestChatsLoading(false); }
  };
  const openRequestChat = async (requestOfferId: string) => {
    // The local screen state can outlive a Supabase auth transition. Check the
    // persisted session before opening chat so a stale UI state never reaches
    // the chat function with a missing bearer token.
    try {
      const authProfile = await getCurrentAuthProfile();
      if (!authProfile) {
        setCurrentAuthUserId(null);
        Alert.alert("Sign in required", "Please sign in to use chat.");
        return;
      }
      setCurrentAuthUserId(authProfile.id);
    } catch (error) {
      Alert.alert("Chat unavailable", backendErrorMessage(error, "Your sign-in could not be verified. Please try again."));
      return;
    }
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
      Alert.alert("Chat could not be opened", backendErrorMessage(error, "Please refresh your messages and try again."));
    } finally { setRequestChatLoading(false); }
  };
  const refreshActiveRequestChat = async () => {
    if (!activeRequestChat?.request_offer_id) return;
    try {
      const thread = await getRequestChat(activeRequestChat.request_offer_id);
      setActiveRequestChat(thread.chat);
      setActiveRequestChatMessages(thread.messages);
      void refreshRequestChats();
    } catch (error) { Alert.alert("Chat refresh failed", backendErrorMessage(error, "Please try again.")); }
  };
  const sendRequestChatText = async (message: string) => {
    if (!activeRequestChat || requestChatSending) return;
    setRequestChatSending(true);
    try {
      const saved = await sendRequestChatMessage(activeRequestChat.chat_id,message);
      setActiveRequestChatMessages((previous) => previous.some((item) => item.id === saved.id) ? previous : [...previous,saved]);
    } catch (error) { Alert.alert("Message not sent", backendErrorMessage(error, "Please check your connection and try again.")); throw error; }
    finally { setRequestChatSending(false); }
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
  // Realtime notifications update the customer workspace immediately. Keep a
  // slower foreground refresh as a fallback for a missed or delayed event.
  useEffect(() => {
    if (!loaded || state.mode !== "customer" || !["home", "requests", "request-detail"].includes(view) || !currentAuthUserId) return;
    let disposed = false;
    let loading = false;
    const refresh = async () => {
      if (disposed || loading || NativeAppState.currentState !== "active") return;
      loading = true;
      try {
        const rows = await getCustomerRequests();
        if (disposed) return;
        const liveRequests = rows.map(mapRemoteCustomerRequest);
        setState((previous) => ({
          ...previous,
          requests: [...liveRequests, ...previous.requests.filter((item) => !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(item.id))],
        }));
      } catch (error) {
        console.warn("Customer request list refresh failed", error);
      } finally { loading = false; }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 60_000);
    const appState = NativeAppState.addEventListener("change", (next) => { if (next === "active") void refresh(); });
    return () => { disposed = true; clearInterval(timer); appState.remove(); };
  }, [loaded, state.mode, view, currentAuthUserId]);

  // Realtime notifications refresh helper offers and active jobs immediately.
  // Retain a slower foreground refresh in case the device misses a notification.
  useEffect(() => {
    if (!loaded || state.mode !== "helper" || !["home", "jobs", "requests"].includes(view)
      || helperSessionStatus !== "ready") return;
    let disposed = false;
    let loading = false;
    const refresh = async () => {
      if (disposed || loading || NativeAppState.currentState !== "active") return;
      loading = true;
      try {
        const work = await getHelperWork();
        if (!disposed) setRemoteHelperWork(work);
      } catch (error) {
        console.warn("Live helper offers refresh failed", error);
      } finally { loading = false; }
    };
    const timer = setInterval(() => { void refresh(); }, 60_000);
    const appState = NativeAppState.addEventListener("change", (next) => { if (next === "active") void refresh(); });
    return () => { disposed = true; clearInterval(timer); appState.remove(); };
  }, [loaded, state.mode, view, helperSessionStatus, currentAuthUserId]);

  useEffect(() => {
    let mounted = true;
    const finishConfirmation = async (url: string) => {
      try {
        const parsed = new URL(url);
        const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
        const authType = parsed.searchParams.get("type") ?? hash.get("type");
        const profile = await handleAuthRedirect(url);
        if (!mounted || !profile) return;
        if (authType === "recovery") {
          await activateCustomerAccount(profile);
          setView("password-reset");
        } else {
          await completeSignedInAccount(profile);
        }
      } catch (error) {
        if (mounted) Alert.alert("Email confirmation failed", backendErrorMessage(error, "Please try signing in again."));
      }
    };
    Linking.getInitialURL().then((url) => { if (url) void finishConfirmation(url); }).catch(() => undefined);
    const subscription = Linking.addEventListener("url", ({ url }) => { void finishConfirmation(url); });
    return () => { mounted = false; subscription.remove(); };
  }, []);


  // Keep screen transitions visible immediately. A fade-to-zero before a native
  // animation can leave Android screens invisible if the animation is interrupted.
  const goBack = () => setView(returnTab);
  const finishPasswordReset = async (password: string) => {
    await updateMyPassword(password);
    Alert.alert("Password updated", "Your password has been changed successfully.");
    setView("home");
  };
  const openSupport = () => {
    setReturnTab(view);
    setView(state.mode === "helper" ? "helper-support" : "inbox");
  };
  const openAdminWorkspace = () => {
    if (helperOnlyAccount && currentAuthUserId) { Alert.alert("Helper account only", "This account can access the helper workspace only."); setView("home"); return; }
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
      Alert.alert("Call unavailable", backendErrorMessage(error, "Your device could not open the phone dialler. You can still use the in-app support inbox."), [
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
  const startLaunchServiceGroup = (serviceIds: string[]) => {
    if (serviceIds.length === 1) { startCompose(serviceIds[0]); return; }
    if (serviceIds.includes("plumbing") && serviceIds.includes("electrical")) {
      Alert.alert("Plumbing and Electrical", "Choose the type of help you need.", [
        { text: "Plumbing", onPress: () => startCompose("plumbing") },
        { text: "Electrical", onPress: () => startCompose("electrical") },
        { text: "Cancel", style: "cancel" },
      ]);
      return;
    }
    if (serviceIds.length) startCompose(serviceIds[0]);
  };
  const openDetail = (request: ServiceRequest, tab?: ViewId) => {
    setSelectedRequestId(request.id);
    setReturnTab(tab ?? (state.mode === "helper" ? "jobs" : "requests"));
    setView("request-detail");
  };
  async function activateCustomerAccount(profile: { id: string; name: string; email: string; phone: string; area: string; address: string; accountType?: "customer" | "helper" }) {
    // A real account must never inherit the sample jobs shown in Explore preview.
    // Helper access is determined by the latest server-side application decision, not signup metadata.
    setCurrentAuthUserId(profile.id);
    const helperSignup = profile.accountType === "helper";
    setHelperAccountLocked(helperSignup);
    setState((previous) => ({
      ...previous, entryCompleted: true, hasLocalCustomerProfile: true, mode: helperSignup ? "helper" : "customer",
      customerName: profile.name || "Neighbour",
      email: profile.email || "",
      phone: profile.phone || "",
      area: profile.area || "",
      savedAddresses: helperSignup || profile.accountType === "helper" ? [] : profile.address ? [profile.address] : [],
      helperApplication: null,
      requests: [], routines: [], reviews: [], supportCases: [], messages: [],
    }));
    setReturnTab("home");
    setView("home");

    let remoteApplication: Awaited<ReturnType<typeof getMyHelperApplication>> = null;
    try {
      remoteApplication = await getMyHelperApplication();
      if (remoteApplication) {
        const evidence = await getMyHelperEvidence().catch(() => []);
        const approved = remoteApplication.status === "approved";
        const helperApplication = mapRemoteHelperApplication(remoteApplication, profile.email, evidence);
        setState((previous) => ({
          ...previous,
          helperApplication,
          mode: approved || helperSignup ? "helper" : "customer",
          ...(approved || helperSignup ? { savedAddresses: [], requests: [], routines: [], reviews: [], supportCases: [], messages: [] } : {}),
        }));
      }
    } catch (error) {
      console.warn("Helper application could not be refreshed after sign-in", error);
    }

    const helperOnly = helperSignup || remoteApplication?.status === "approved";
    if (helperOnly) {
      setHelperAccountLocked(true);
      setCustomerAddressRecords([]);
      setCustomerServiceAreas([]);
      setRemoteSupportMessages([]);
    }
    if (!helperOnly) void (async () => {
      try {
        const remoteRequests = await getCustomerRequests();
        setState((previous) => ({ ...previous, requests: remoteRequests.map(mapRemoteCustomerRequest) }));
      } catch (error) {
        console.warn("Customer requests could not be refreshed after sign-in", error);
      }
      try {
        const workflows = await getMyCustomerWorkflows();
        setCustomerAddressRecords(workflows.saved_addresses ?? []);
        setCustomerServiceAreas(workflows.service_areas ?? []);
        setState((previous) => ({
          ...previous,
          savedAddresses: (workflows.saved_addresses ?? []).map((item) => item.address_line),
          customerName: workflows.customer_profile?.display_name || previous.customerName,
          phone: workflows.customer_profile?.phone_e164 ?? previous.phone,
        }));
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
          description: workflows.support_messages.filter((message) => message.case_id === item.id && message.author_id === profile.id).map((message) => message.body).join("\n"),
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
        setCustomerWorkflowsLoaded(true);
      } catch (error) {
        console.warn("Customer preferences could not be refreshed after sign-in", error);
      }
    })();
    return remoteApplication;
  }
  const completeSignedInAccount = async (authenticated: Awaited<ReturnType<typeof signInCustomer>>) => {
    const application = await activateCustomerAccount(authenticated);
    if (application?.status === "approved") {
      setHelperAccountLocked(true);
      setState((previous) => ({ ...previous, mode: "helper" }));
      setReturnTab("home");
      setView("home");
      return;
    }
    if (authenticated.accountType === "helper") {
      setHelperAccountLocked(true);
      setState((previous) => ({ ...previous, mode: "helper" }));
      setReturnTab("you");
      setView(application ? "application-status" : "helper-application-edit");
    }
  };
  const completeCustomerAccess = async (profile: CustomerEntryProfile, password: string, intent: "login" | "signup") => {
    if (intent === "signup") {
      const result = await signUpCustomer(profile, password);
      if (result.verificationRequired || !result.profile) return { verificationRequired: true };
      await completeSignedInAccount(result.profile);
      return { verificationRequired: false };
    }
    const authenticated = await signInCustomer(profile.email, password);
    await completeSignedInAccount(authenticated);
    return { verificationRequired: false };
  };
  const completeGoogleAccess = async () => {
    const authenticated = await signInWithGoogle();
    await completeSignedInAccount(authenticated);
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
  const openApprovedHelperWorkspace = () => {
    setState((previous) => ({ ...previous, entryCompleted: true, hasLocalCustomerProfile: true, mode: "helper" }));
    setReturnTab("home");
    setView("home");
    setTrackingEnabled(false);
  };
  // Keep the separately labelled EntryFlow sample entry point available.
  const previewApprovedHelperDemo = openApprovedHelperWorkspace;
  const openOperationsPreview = () => {
    if (helperOnlyAccount && currentAuthUserId) { Alert.alert("Helper account only", "This account can access the helper workspace only."); setView("home"); return; }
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
      let caseId = activeSupportCaseId ?? state.supportCases.find((item) => /^[0-9a-f-]{36}$/i.test(item.id) && !["closed", "resolved"].includes(item.status.toLowerCase()))?.id ?? null;
      if (caseId) setActiveSupportCaseId(caseId);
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
    } catch (error) { Alert.alert("Message not sent", backendErrorMessage(error, "Please try again.")); }
  };

  const saveNotificationPreferences = async (preferences: NotificationPreferences) => {
    const profile = await getCurrentAuthProfile();
    if (profile) {
      try {
        await updateCustomerNotificationPreferences({ requestUpdates: preferences.requestUpdates, routineReminders: preferences.routineReminders, communityNews: preferences.communityNews, smsRequestUpdates: preferences.smsRequestUpdates, smsRoutineReminders: preferences.smsRoutineReminders });
      } catch (error) {
        Alert.alert("Preferences not saved", backendErrorMessage(error, "Could not save notification preferences."));
        return;
      }
    }
    setState((previous) => ({ ...previous, notificationPreferences: preferences }));
  };

  const loadReviewQueue = async () => {
    if (helperOnlyAccount && currentAuthUserId) { setReviewQueue(null); setReviewQueueError("This account is limited to the helper workspace."); return; }
    setReviewQueueLoading(true); setReviewQueueError("");
    try { setReviewQueue(await getVerificationReviewQueue()); }
    catch (error) { setReviewQueue(null); setReviewQueueError(backendErrorMessage(error, "This account does not have reviewer access.")); }
    finally { setReviewQueueLoading(false); }
  };
  const openOperationsDashboard = async () => {
    if (helperOnlyAccount && currentAuthUserId) { Alert.alert("Helper account only", "This account cannot open customer or admin areas."); setView("home"); return; }
    const profile = await getCurrentAuthProfile();
    if (!profile) { Alert.alert("Reviewer sign-in required", "Sign in with an authorised verification reviewer or operations administrator account to open the live dashboard."); return; }
    setState((previous) => ({ ...previous, entryCompleted: true, mode: "customer" }));
    setView("operations-dashboard"); setReviewQueue(null);
    void loadReviewQueue();
  };
  const openReviewerEvidence = async (evidenceId: string) => {
    try { const result = await getReviewerEvidenceLink(evidenceId); await Linking.openURL(result.signedUrl); }
    catch (error) { Alert.alert("Document not opened", backendErrorMessage(error, "The file is not available for review.")); }
  };
  const decideApplication = async (applicationId: string, decision: "approved" | "rejected" | "more_information_required") => {
    const reasonCode = decision === "approved" ? "verification_completed" : decision === "rejected" ? "verification_failed" : "additional_information_required";
    try { await decideHelperApplication(applicationId, decision, reasonCode); await loadReviewQueue(); Alert.alert("Decision recorded", "The helper application decision has been saved and audited."); }
    catch (error) { Alert.alert("Decision not saved", backendErrorMessage(error, "The server rejected this decision.")); }
  };

  const saveHelperApplication = async (application: HelperApplicationDraft, ninImageUri: string, additionalDocumentUri?: string): Promise<string> => {
    const profile = await getCurrentAuthProfile();
    if (!profile) throw new Error("Sign in or create a customer account and verify your email before applying. Your application has not been saved.");
    if (profile.email.trim().toLowerCase() !== application.email.trim().toLowerCase()) {
      throw new Error("The application email must match the signed-in account email.");
    }
    const existingApplication = await getMyHelperApplication();
    const canResumeSubmittedApplication = existingApplication
      && ["submitted", "under_review"].includes(existingApplication.status);
    const saved = canResumeSubmittedApplication ? existingApplication : await submitHelperApplication({
      fullName: application.fullName,
      phone: application.phone,
      whatsapp: application.whatsappPhone || application.phone,
      services: application.services,
      areas: application.areas,
      available: application.available,
      verificationConsent: true,
      consentVersion: "helper-manual-review-v1",
    });
    // Reuse an already-submitted application when the applicant is only retrying
    // missing documents. The server intentionally blocks duplicate submissions
    // while an application is awaiting review; evidence uploads remain allowed.
    let evidence = await getMyHelperEvidence();
    const canReuse = (kind: "identity_front" | "identity_back") => evidence.some((item) => item.kind === kind && item.review_state !== "rejected");
    if (!canReuse("identity_front")) {
      if (!ninImageUri) throw new Error("Your application was saved, but the NIN image is still missing. Return to Identity and add a clear image to finish submitting.");
      await uploadHelperEvidence(saved.id, "identity_front", ninImageUri);
      evidence = await getMyHelperEvidence();
    }
    if (additionalDocumentUri && !canReuse("identity_back")) {
      await uploadHelperEvidence(saved.id, "identity_back", additionalDocumentUri);
      evidence = await getMyHelperEvidence();
    }
    const next = mapRemoteHelperApplication(saved, profile.email, evidence as HelperEvidenceStatus[]);
    setState((previous) => ({ ...previous, helperApplication: next }));
    return saved.id;
  };

  const refreshHelperApplicationStatus = async (showAlert = true) => {
    try {
      const [profile, remote] = await Promise.all([getCurrentAuthProfile(), getMyHelperApplication()]);
      if (!profile || !remote) throw new Error("Your saved helper application could not be found.");
      const next = mapRemoteHelperApplication(remote, profile.email, []);
      const wasAlreadyApproved = state.helperApplication?.remoteStatus === "approved";
      const approved = next.remoteStatus === "approved";
      setState((previous) => ({ ...previous, helperApplication: next, ...(approved ? { mode: "helper" as const } : {}) }));
      if (approved) {
        setReturnTab("home");
        setView("home");
        if (showAlert && !wasAlreadyApproved) Alert.alert("Helper approval successful", "Your helper application has been approved successfully. Welcome to your helper dashboard.");
      } else {
        setReturnTab("you");
        setView("application-status");
        if (showAlert) Alert.alert("Application status refreshed", next.remoteStatus === "rejected"
          ? "Your application was rejected. Read the review team’s note and apply again."
          : "Your application is still in manual review. You will receive an update when the review status changes.");
      }
    } catch (error) {
      Alert.alert("Status not refreshed", backendErrorMessage(error, "Please try again."));
    }
  };

  const submitSignedInHelperApplication = async (application: HelperApplicationDraft, ninImageUri: string, additionalDocumentUri?: string) => {
    await saveHelperApplication(application, ninImageUri, additionalDocumentUri);
    setView("application-status");
    Alert.alert(
      "Application received",
      "Your NIN-card image has been submitted privately. An admin will review it and any optional supporting image, then approve or reject your application. You cannot receive jobs until approval."
    );
  };

  useEffect(() => {
    if (!loaded || state.mode !== "helper" || helperSessionStatus !== "ready" || !currentAuthUserId || !remoteHelperWork) return;
    if (remoteHelperWork.availability_state === "online" || remoteHelperWork.availability_state === "busy") { helperAutoEnableRef.current = false; return; }
    if (helperAutoEnableRef.current) return;
    helperAutoEnableRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const position = await requestDeviceGpsPosition();
        if (cancelled) return;
        await setHelperAvailability(true, { latitude: position.coords.latitude, longitude: position.coords.longitude });
        if (!cancelled) await refreshLiveHelperWork();
      } catch {
        helperAutoEnableRef.current = false;
        if (!cancelled) Alert.alert("Location needed", "Turn on your phone's location and allow Neighbourhood Help to access it. Your approved helper account will then receive matching requests automatically.", [
          { text: "Not now", style: "cancel" },
          { text: "Turn on location", onPress: openPhoneLocationSettings },
        ]);
      }
    })();
    return () => { cancelled = true; };
  }, [loaded, state.mode, helperSessionStatus, currentAuthUserId, remoteHelperWork]);

  const handleHelperOffer = async (offerId: string, accept: boolean) => {
    if (accept) { Alert.alert("Agree on the price first", "Use Accept price or Send counteroffer. The job is assigned only after both sides agree."); return; }
    try {
      await respondToHelperOffer(offerId, false);
      await refreshLiveHelperWork();
      Alert.alert("Offer declined", "You declined this request.");
    } catch (error) { Alert.alert("Offer response not saved", backendErrorMessage(error, "Refresh your offers and try again.")); }
  };
  const handleHelperAdvance = async (requestId: string, status: HelperJobStage) => {
    try { await updateHelperJobStatus(requestId, status); patchRequest(requestId, { status }); await refreshLiveHelperWork(); }
    catch (error) { Alert.alert("Job update not saved", backendErrorMessage(error, "The server rejected this job transition.")); }
  };
  const handleHelperCompletion = async (requestId: string, code: string) => {
    try { await confirmHelperJobCompletion(requestId, code); await refreshLiveHelperWork(); Alert.alert("Job completed", "The customer's code was accepted. The job has been marked completed on the server."); }
    catch (error) { Alert.alert("Completion not confirmed", backendErrorMessage(error, "Check the code with the customer and try again.")); }
  };

  const signOut = () => Alert.alert("Sign out?", "You'll return to the welcome screen. Your local preview data will stay saved on this device.", [
    { text: "Cancel", style: "cancel" },
    { text: "Sign out", style: "destructive", onPress: () => {
      // Finish Supabase sign-out before showing the login screen. Otherwise a
      // fast re-login can race this pending sign-out and lose the new session.
      void (async () => {
        try {
          await signOutCustomer();
        } catch (error) {
          Alert.alert("Sign out failed", backendErrorMessage(error, "Please check your connection and try again."));
          return;
        }
        const pushToken = expoPushTokenRef.current;
        if (pushToken) {
          void unregisterExpoPushToken(pushToken).catch((error) => console.warn("Push token could not be removed on sign-out", error));
          expoPushTokenRef.current = null;
        }
        setCurrentAuthUserId(null);
        setCustomerWorkflowsLoaded(false);
        reviewAutoPromptedRef.current.clear();
        setHelperAccountLocked(false);
        setCustomerAddressRecords([]);
        setCustomerServiceAreas([]);
        setState((previous) => ({ ...previous, entryCompleted: false, mode: "customer", helperApplication: null, savedAddresses: [] }));
        setView("home");
        setTrackingEnabled(false);
        setTrackingRequestId(null);
      })();
    } }
  ]);

  const patchRequest = (id: string, patch: Partial<ServiceRequest>) => {
    setState((previous) => ({ ...previous, requests: previous.requests.map((item) => item.id === id ? { ...item, ...patch } : item) }));
  };
  const createRequest = async (input: { serviceId: string; description: string; area: string; address: string; preferredWindow: string; scheduledAt?: string; budgetMinor?: number; location: GeoPoint }) => {
    const authProfile = await getCurrentAuthProfile();
    let request: ServiceRequest;
    if (authProfile) {
      const saved = await createServiceRequest({ serviceId: input.serviceId, description: input.description, area: input.area, address: input.address, preferredWindow: input.preferredWindow, scheduledAt: input.scheduledAt, latitude: input.location.latitude, longitude: input.location.longitude, budgetMinor: input.budgetMinor });
      request = {
        id: saved.id, serviceId: saved.service_id, taskTitle: saved.task_title, description: saved.description,
        area: saved.area, address: saved.address_snapshot.address, preferredWindow: saved.preferred_window,
        scheduledAt: saved.scheduled_at ?? undefined, requestedOn: "Just now", status: saved.status, paymentState: saved.payment_state ?? "unpaid",
        helperId: null, completionCode: null, customerBudgetMinor: saved.customer_budget_minor ?? input.budgetMinor ?? null, agreedPriceMinor: null, agreedCurrency: "NGN", customerLocation: input.location, trackingProgress: 0,
      };
    } else {
      const service = serviceFor(input.serviceId);
      const now = new Date();
      request = {
        id: "NH-" + now.getTime().toString(36) + "-" + Math.random().toString(36).slice(2, 6), serviceId: service.id,
        taskTitle: input.description.trim() ? input.description.trim().slice(0, 54) : service.name,
        description: input.description.trim() || service.description, area: input.area, address: input.address.trim(),
        preferredWindow: input.preferredWindow, scheduledAt: input.scheduledAt, requestedOn: "Just now", status: "matching",
        helperId: null, completionCode: String(Math.floor(100000 + Math.random() * 900000)), customerBudgetMinor: input.budgetMinor ?? null, agreedPriceMinor: null, agreedCurrency: "NGN",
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
        Alert.alert("Routine not saved", backendErrorMessage(error, "Check the date, address and network connection."));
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
            catch (error) { Alert.alert("Schedule not cancelled", backendErrorMessage(error, "Please retry.")); return; }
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
    } catch (error) { Alert.alert("Notifications not updated", backendErrorMessage(error, "Please try again.")); }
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
      } catch (error) { Alert.alert("Request unavailable", backendErrorMessage(error, "Refresh your requests and try again.")); }
    } else if (reference.aggregateType === "helper_application") {
      void refreshHelperApplicationStatus(false);
    }
  };

  const refreshCustomerRequestStatus = async (request: ServiceRequest, silent = false) => {
    try {
      const rows = await getCustomerRequests();
      const latest = rows.find((row) => row.id === request.id);
      if (!latest) throw new Error("This request could not be found in your customer account.");
      const mapped = mapRemoteCustomerRequest(latest);
      patchRequest(request.id, mapped);
      const justCompleted = request.status !== "completed" && mapped.status === "completed" && Boolean(mapped.helperId);
      if (!silent && !justCompleted) Alert.alert("Request updated", "The latest status has been loaded from Supabase.");
    } catch (error) {
      if (!silent) Alert.alert("Status not refreshed", backendErrorMessage(error, "Please try again."), [
        { text: "Close", style: "cancel" },
        { text: "Try again", onPress: () => { void refreshCustomerRequestStatus(request); } },
      ]);
    }
  };

  const issueCompletionCode = async (request: ServiceRequest) => {
    const profile = await getCurrentAuthProfile();
    if (!profile) { Alert.alert("Sign in required", "Completion codes are available only for live service requests in your signed-in account."); return; }
    setCompletionCodeLoading(true);
    try {
      const result = await issueCustomerCompletionCode(request.id);
      setCompletionCodes((previous) => ({ ...previous, [request.id]: { code: result.code, expiresAt: result.expiresAt } }));
    } catch (error) {
      Alert.alert("Code not generated", backendErrorMessage(error, "Please try again after a short wait."));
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
            Alert.alert("Cancellation not completed", backendErrorMessage(error, "Please try again."));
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
        const completedRequest: ServiceRequest = { ...request, status: "completed", completionCode: null, trackingProgress: 100, locationSharingActive: false };
        patchRequest(request.id, completedRequest);
        setTrackingEnabled(false);
        setTrackingRequestId(null);
        if (completedRequest.helperId && !state.reviews.some((review) => review.requestId === completedRequest.id)) {
          setReviewingRequest(completedRequest);
          setReturnTab("requests");
          setView("review-compose");
          return;
        }
        Alert.alert("Request completed", "Thanks for confirming. This request is now marked as complete.");
      } }
    ]);
  };
  const openPublicHelperProfile = async (request: ServiceRequest) => {
    if (!request.helperId || request.id.startsWith("NH-")) {
      Alert.alert("Profile unavailable", "A live helper profile is available after a verified helper accepts your request.");
      return;
    }
    setPublicHelperProfile(null);
    setPublicHelperProfileLoading(true);
    setView("helper-public-profile");
    try {
      const profile = await getPublicHelperProfile(request.helperId);
      setPublicHelperProfile(profile);
    } catch (error) {
      setView("request-detail");
      Alert.alert("Profile not available", backendErrorMessage(error, "Please try again."));
    } finally {
      setPublicHelperProfileLoading(false);
    }
  };

  const openReview = (request: ServiceRequest) => {
    if (request.status !== "completed" || !request.helperId) return;
    reviewAutoPromptedRef.current.add(request.id);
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
      } catch (error) { Alert.alert("Review not submitted", backendErrorMessage(error, "This service may not be eligible for a review yet.")); return; }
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
      } catch (error) { Alert.alert("Support request not sent", backendErrorMessage(error, "Please try again.")); return; }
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
    if (mode === "customer" && helperOnlyAccount) { Alert.alert("Helper account only", "This account is limited to the helper workspace."); return; }
    setState((previous) => ({ ...previous, mode }));
    setView("home");
    setTrackingEnabled(false);
    setTrackingRequestId(null);
  };

  const allServicesScreen = () => {
    const homeIds = new Set(["laundry", "cleaning"]);
    const filtered = getLaunchServiceGroups().filter((service) => {
      const inCategory = catalogueCategory === "All"
        || (catalogueCategory === "Home" && homeIds.has(service.id))
        || (catalogueCategory === "Repairs" && service.id === "plumbing-electrical")
        || (catalogueCategory === "Errands" && service.id === "market");
      return inCategory && `${service.name} ${service.shortName} ${service.description}`.toLowerCase().includes(catalogueQuery.trim().toLowerCase());
    });
    return <View style={styles.flex}>
      <BackHeader title="All services" onBack={goBack} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.catalogueSearch}>
          <Ionicons name="search-outline" size={19} color={C.secondary} />
          <TextInput accessibilityLabel="Search services" value={catalogueQuery} onChangeText={setCatalogueQuery} placeholder={'Try “laundry” or “market shopping”'} placeholderTextColor={C.subtle} returnKeyType="search" style={styles.catalogueSearchInput} />
          {catalogueQuery ? <Pressable accessibilityRole="button" accessibilityLabel="Clear service search" onPress={() => setCatalogueQuery("")}><Ionicons name="close-circle" size={18} color={C.subtle} /></Pressable> : null}
        </View>
        <View style={styles.catalogueCategories}>
          {(["All", "Home", "Repairs", "Errands"] as const).map((category) => <Pressable accessibilityRole="button" accessibilityState={{ selected: catalogueCategory === category }} key={category} onPress={() => setCatalogueCategory(category)} style={[styles.catalogueCategory, catalogueCategory === category && styles.catalogueCategoryActive]}><Text style={[styles.catalogueCategoryText, catalogueCategory === category && styles.catalogueCategoryTextActive]}>{category}</Text></Pressable>)}
        </View>
        <View style={styles.catalogueGrid}>
          {filtered.map((service) => {
            const quoteFirst = service.serviceIds.some((id) => QUOTE_FIRST_SERVICE_IDS.has(id));
            return <Pressable accessibilityRole="button" key={service.id} onPress={() => startLaunchServiceGroup(service.serviceIds)} style={({ pressed }) => [styles.catalogueCard, pressed && styles.pressed]}>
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
              </View>
            </Pressable>;
          })}
        </View>
        {!filtered.length ? <EmptyState icon="search-outline" title="No services found" detail="Try a different search or choose another category." action="Clear search" onAction={() => { setCatalogueQuery(""); setCatalogueCategory("All"); }} /> : null}
        <Text style={styles.catalogueFootnote}>We're launching with Laundry, Cleaning, Errands and Market, Water, Plumbing and Electrical, and Waste Disposal. Your helper confirms availability and timing after responding to your request.</Text>
      </ScrollView>
    </View>;
  };

  const customerHome = () => {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const active = state.requests.find((item) => !["completed", "cancelled"].includes(item.status));
    const lastCompleted = state.requests.find((item) => item.status === "completed" && LAUNCH_SERVICE_IDS.has(item.serviceId));
    const launchServices = getLaunchServiceGroups();
    const visibleServices = (serviceSearch.trim()
      ? launchServices.filter((service) => `${service.name} ${service.shortName} ${service.description}`.toLowerCase().includes(serviceSearch.trim().toLowerCase()))
      : launchServices).slice(0, launchServices.length);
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
        {!active && !serviceSearch.trim() ? (
          <View style={styles.heroCard}>
            <View style={styles.heroBadge}>
              <Ionicons name="checkmark-circle" size={12} color={C.accent} />
              <Text style={styles.heroBadgeText}>NEIGHBOURHOOD HELP</Text>
            </View>
            <Text style={styles.heroTitle}>Everyday help, made easier.</Text>
            <Text style={styles.heroDescription}>Choose a service, share the details and agree the price with your helper before work begins.</Text>
            <View pointerEvents="none" style={styles.heroDecoration}>
              <Ionicons name="home" size={56} color={C.accent} />
            </View>
          </View>
        ) : null}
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
            <Pressable accessibilityRole="button" key={service.id} onPress={() => startLaunchServiceGroup(service.serviceIds)} style={({ pressed }) => [styles.homeServiceTile, pressed && styles.pressed]}>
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
      { serviceId: "waste", title: "Weekly waste collection", frequency: "Weekly", subtitle: "Keep household waste under control" },
      { serviceId: "laundry", title: "Fortnightly ironing", frequency: "Every 2 weeks", subtitle: "Fresh clothes, on a schedule" },
      { serviceId: "water", title: "Regular water supply", frequency: "Every 2 weeks", subtitle: "Arrange a household water refill" },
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
        <View style={{ paddingTop: 4, gap: 6 }}>
          <Text style={{ color: C.ink, fontSize: 27, fontWeight: "800" }}>Your inbox</Text>
          <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 20 }}>Private conversations with helpers and messages from support, all in one place.</Text>
          <View style={{ flexDirection: "row", gap: 9, marginTop: 10 }}>
            <View style={{ flex: 1, borderRadius: 15, padding: 13, backgroundColor: C.primarySoft, gap: 3 }}>
              <Text style={{ color: C.primary, fontSize: 21, fontWeight: "800" }}>{requestChats.length}</Text>
              <Text style={{ color: C.secondary, fontSize: 11, fontWeight: "700" }}>HELPER CHATS</Text>
            </View>
            <View style={{ flex: 1, borderRadius: 15, padding: 13, backgroundColor: C.surfaceMuted, gap: 3 }}>
              <Text style={{ color: C.ink, fontSize: 21, fontWeight: "800" }}>{remoteCases.length}</Text>
              <Text style={{ color: C.secondary, fontSize: 11, fontWeight: "700" }}>SUPPORT CASES</Text>
            </View>
          </View>
        </View>
        <View style={[styles.messageSegments, { marginTop: 18, marginBottom: 16 }]}>
          {(["all", "chats", "support"] as const).map((filter) => (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: messageFilter === filter }} key={filter} onPress={() => setMessageFilter(filter)}
              style={[styles.messageSegment, { flex: 1, alignItems: "center" }, messageFilter === filter && styles.messageSegmentActive]}>
              <Text style={[styles.messageSegmentText, messageFilter === filter && styles.messageSegmentTextActive]}>{filter === "all" ? "All messages" : filter === "chats" ? "Helpers" : "Support"}</Text>
            </Pressable>
          ))}
        </View>
        {messageFilter !== "support" ? (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View><Text style={styles.sectionTitle}>Helper conversations</Text><Text style={styles.messageSectionSub}>Discuss the service and agreed price privately.</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Refresh helper conversations" onPress={() => { void refreshRequestChats(); }} style={{ padding: 8 }}><Ionicons name="refresh-outline" size={19} color={C.primary} /></Pressable>
            </View>
            <RequestChatsList chats={requestChats} loading={requestChatsLoading} onRefresh={() => { void refreshRequestChats(); }} onOpen={(offerId) => { void openRequestChat(offerId); }} />
          </View>
        ) : null}
        {messageFilter !== "chats" ? (
          <View style={{ gap: 11, marginTop: messageFilter === "all" ? 22 : 0 }}>
            <View style={{ gap: 5 }}>
              <Text style={styles.sectionTitle}>Neighbourhood Help support</Text>
              <Text style={styles.messageSectionSub}>For payment questions, service problems, safety concerns or account help.</Text>
            </View>
            <View style={styles.supportTopicsGrid}>
              {topicOptions.map((topic) => (
                <Pressable accessibilityRole="button" key={topic} onPress={() => { setSupportTopicDraft(topic + ": "); setMessageFilter("support"); }}
                  style={[styles.supportTopicChip, { minHeight: 44, borderRadius: 13 }]}>
                  <Text style={styles.supportTopicText}>{topic}</Text><Ionicons name="chevron-forward" size={13} color={C.primary} />
                </Pressable>
              ))}
            </View>
            {remoteCases.length ? (
              <View style={{ gap: 9 }}>
                <SectionHeading title="Your support cases" />
                {remoteCases.map((item) => {
                  const request = state.requests.find((candidate) => candidate.id === item.requestId);
                  const selected = item.id === selectedCaseId;
                  return <Pressable accessibilityRole="button" key={item.id} onPress={() => setActiveSupportCaseId(item.id)}
                    style={({ pressed }) => [styles.supportCaseCard, { borderRadius: 16, padding: 14, borderColor: selected ? C.primary : C.line, backgroundColor: selected ? C.primarySoft : C.surface }, pressed && styles.pressed]}>
                    <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: selected ? "#FFFFFF" : C.surfaceMuted, alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name="headset-outline" size={19} color={C.primary} />
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={styles.cardTitle}>{item.category.replaceAll("_", " ")}</Text>
                      <Text style={styles.cardSub} numberOfLines={1}>{request?.taskTitle ?? (item.requestId || "General support")}</Text>
                      <Text style={styles.smallMuted}>Opened {formatTime(item.createdAt)} · {item.status.replaceAll("_", " ")}</Text>
                    </View>
                    <Ionicons name={selected ? "chevron-down" : "chevron-forward"} size={17} color={C.subtle} />
                  </Pressable>;
                })}
              </View>
            ) : null}
            <View style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 14, gap: 12 }}>
              <View style={styles.supportConversationHeader}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.sectionTitle}>{selectedCaseId ? "Support conversation" : "Start a support conversation"}</Text>
                  <Text style={styles.messageSectionSub}>{selectedCaseId ? "Continue your existing case." : "Send a message to open a support case."}</Text>
                </View>
                <View style={styles.supportOnlinePill}><View style={styles.supportOnlineDot} /><Text style={styles.supportOnlineText}>Support</Text></View>
              </View>
              {liveMessages.map((message) => (
                <View key={message.id} style={[styles.supportMessageBubble, { maxWidth: "88%", padding: 12, borderRadius: 16 }, message.author_id === currentAuthUserId && styles.supportMessageMine]}>
                  <Text style={styles.supportMessageAuthor}>{message.author_id === currentAuthUserId ? "You" : "Neighbourhood Help"} · {new Date(message.created_at).toLocaleString()}</Text>
                  <Text style={styles.supportMessageText}>{message.body}</Text>
                </View>
              ))}
              {!liveMessages.length ? (
                <View style={{ alignItems: "center", paddingVertical: 14, gap: 7 }}>
                  <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}><Ionicons name="chatbubble-ellipses-outline" size={21} color={C.primary} /></View>
                  <Text style={styles.cardTitle}>{selectedCaseId ? "No replies yet" : "We’re here to help"}</Text>
                  <Text style={[styles.cardSub, { textAlign: "center" }]}>{selectedCaseId ? "Send a follow-up message below." : "Choose a topic above or write your first message below."}</Text>
                </View>
              ) : null}
              <SupportComposer initialMessage={supportTopicDraft} onMessageConsumed={() => setSupportTopicDraft("")} onSend={(message) => { void sendSupportInboxMessage(message); }} />
            </View>
            <Text style={styles.formFootnote}>Helper conversations stay private to the request. Support cases are handled separately by the Neighbourhood Help team.</Text>
          </View>
        ) : null}
      </ScrollView>
    );
  };

  const helperLoadingScreen = (title: string) => <View style={styles.flex}><BackHeader title={title} onBack={goBack} /><View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your helper workspace…</Text></View></View>;
  const helperConnectionProblem = (title: string) => <View style={styles.flex}><BackHeader title={title} onBack={goBack} /><View style={styles.subPageContent}><View style={styles.infoStrip}><Ionicons name="wifi-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>Connection problem</Text></View><Text style={styles.formTitle}>Check your connection</Text><Text style={styles.formSubtitle}>We couldn’t reach Neighbourhood Help. Check your internet connection and try again later. Your helper account has not been marked inactive.</Text><AppButton label="Try again" icon="refresh-outline" onPress={() => { void refreshLiveHelperWork(); }} /></View></View>;

  const helperHome = () => {
    if (helperSessionStatus === "loading" || helperSessionStatus === "unknown") return helperLoadingScreen("Helper workspace");
    if (helperSessionStatus === "offline") return helperConnectionProblem("Helper workspace");
    if (helperSessionStatus === "ready" && remoteHelperWork) return <LiveHelperWorkspaceScreen section="all" helperName={displayPersonName(state.helperApplication?.fullName || state.customerName)} work={remoteHelperWork} focusRequestId={focusedHelperOfferRequestId} onRefresh={() => { void refreshLiveHelperWork(); }} onRespond={handleHelperOffer} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAdvance={handleHelperAdvance} onConfirm={handleHelperCompletion} />;
    if (helperSessionStatus === "blocked") return <View style={styles.flex}><BackHeader title="Helper workspace" onBack={goBack} /><View style={styles.subPageContent}><View style={styles.infoStrip}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>Live helper access is available after an admin approves your NIN-card image and helper application.</Text></View><Text style={styles.formTitle}>Not ready for live jobs yet</Text><Text style={styles.formSubtitle}>{helperSessionMessage || "Your helper account has not passed all required checks."}</Text><AppButton label="Check again" icon="refresh-outline" onPress={() => { void refreshLiveHelperWork(); }} /><AppButton label="View helper application" variant="secondary" onPress={() => setView(state.helperApplication ? "application-status" : "helper-application-edit")} /></View></View>;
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
            <Switch accessibilityLabel="Helper availability" value={state.helperOnline} onValueChange={(value) => setState((previous) => ({ ...previous, helperOnline: value }))} trackColor={{ false: C.line, true: C.primarySoft }} thumbColor={state.helperOnline ? C.primary : "#FFFFFF"} />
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
    if (helperSessionStatus === "loading" || helperSessionStatus === "unknown") return helperLoadingScreen("Available requests");
    if (helperSessionStatus === "offline") return helperConnectionProblem("Available requests");
    if (helperSessionStatus === "ready" && remoteHelperWork) return <LiveHelperWorkspaceScreen section="offers" helperName={displayPersonName(state.helperApplication?.fullName || state.customerName)} work={remoteHelperWork} focusRequestId={focusedHelperOfferRequestId} onRefresh={() => { void refreshLiveHelperWork(); }} onRespond={handleHelperOffer} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAdvance={handleHelperAdvance} onConfirm={handleHelperCompletion} />;
    if (helperSessionStatus === "blocked") return <View style={styles.flex}><BackHeader title="Available requests" onBack={goBack} /><View style={styles.subPageContent}><Text style={styles.formTitle}>Live offers unavailable</Text><Text style={styles.formSubtitle}>{helperSessionMessage}</Text><AppButton label="Refresh eligibility" onPress={() => { void refreshLiveHelperWork(); }} /></View></View>;
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      <View style={styles.infoStrip}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>DEMO PREVIEW · These sample requests are stored on this device. They are not live customer assignments.</Text></View>
      <ScreenHeading title="Available requests" subtitle="Sample requests are shown for exploring the helper workflow. Live offers require an admin-approved helper account." />
      {!state.helperOnline ? <EmptyState icon="pause-circle-outline" title="You're offline" detail="Turn your availability on from the Home tab." /> : eligibleRequests.length ? eligibleRequests.map((request) => <HelperRequestCard key={request.id} request={request} onPress={() => openDetail(request, "requests")} />) : <EmptyState icon="search-outline" title="No matching requests yet" detail="New requests appear when your service, area and capacity match." />}
    </ScrollView>;
  };

  const helperJobs = () => {
    if (helperSessionStatus === "loading" || helperSessionStatus === "unknown") return helperLoadingScreen("My jobs");
    if (helperSessionStatus === "offline") return helperConnectionProblem("My jobs");
    if (helperSessionStatus === "ready" && remoteHelperWork) return <LiveHelperWorkspaceScreen section="all" helperName={displayPersonName(state.helperApplication?.fullName || state.customerName)} work={remoteHelperWork} focusRequestId={focusedHelperOfferRequestId} onRefresh={() => { void refreshLiveHelperWork(); }} onRespond={handleHelperOffer} onOpenChat={(offerId) => { void openRequestChat(offerId); }} onAdvance={handleHelperAdvance} onConfirm={handleHelperCompletion} />;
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
    const isConnectionUnavailable = helperSessionStatus === "offline";
    const displayName = displayPersonName(isLiveApproved || isConnectionUnavailable ? (state.helperApplication?.fullName || state.customerName) : currentHelper.name, "Helper");
    const liveAvailability = remoteHelperWork?.availability_state;
    const availabilityLabel = isLiveApproved ? (liveAvailability === "online" ? "Online and receiving eligible offers" : liveAvailability === "busy" ? "At active job capacity" : "Offline") : isLiveBlocked ? "Unavailable until admin approval" : state.helperOnline ? "Demo preview · online" : "Demo preview · offline";
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <ScreenHeading title="Helper profile" subtitle="Your work profile and admin approval status." />
        <View style={styles.profileCard}><Avatar initials={displayName.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase()} /><View style={{ flex: 1 }}><Text style={styles.profileName}>{displayName}</Text><Text style={styles.rowSub}>{isLiveApproved ? (state.helperApplication?.services.map((id) => serviceFor(id).shortName).join(", ") || "Approved helper") : currentHelper.specialty}</Text><Text style={styles.memberLabel}>{isLiveApproved ? "APPROVED HELPER" : isConnectionUnavailable ? "STATUS TEMPORARILY UNAVAILABLE" : isLiveBlocked ? "APPROVAL REQUIRED" : "DEMO PROFILE ONLY"}</Text></View></View>
        {isLiveApproved ? <View style={styles.infoStrip}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>Your helper access is active because an admin approved your NIN-card image and application.</Text></View> : <View style={styles.infoStrip}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.infoStripText}>{isConnectionUnavailable ? "Your helper status could not be refreshed. Check your internet connection and try again later." : isLiveBlocked ? helperSessionMessage : "This is sample helper data only. It is not approved for real work."}</Text></View>}
        {state.helperApplication ? <MenuRow icon="clipboard-outline" title="Application status" detail={state.helperApplication.remoteStatus?.replaceAll("_", " ") ?? "Local preview application"} onPress={openApplicationStatus} /> : null}
        <MenuRow icon="create-outline" title="Edit work profile" detail="The live helper profile is managed after reviewer approval." onPress={() => { setReturnTab("you"); setView("helper-profile-edit"); }} />
        <MenuRow icon="briefcase-outline" title="Services" detail={isLiveApproved ? (state.helperApplication?.services.map((id) => serviceFor(id).shortName).join(", ") || "Approved services") : currentHelper.services.map((id) => serviceFor(id).shortName).join(", ")} onPress={() => { setReturnTab("you"); setView("helper-profile-edit"); }} />
        <MenuRow icon="location-outline" title="Service areas" detail={isLiveApproved ? (state.helperApplication?.areas.join(", ") || "Approved areas") : currentHelper.areas.join(", ")} onPress={() => { setReturnTab("you"); setView("helper-profile-edit"); }} />
        <MenuRow icon="notifications-outline" title="Notifications" detail="Matching offers and active job updates" onPress={() => { setReturnTab("you"); setView("notifications"); }} />
        <MenuRow icon="calendar-outline" title="Working hours" detail={state.helperAvailabilitySchedule.days.length ? state.helperAvailabilitySchedule.days.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(" · ") + " · " + state.helperAvailabilitySchedule.startTime + "–" + state.helperAvailabilitySchedule.endTime : "No working days selected"} onPress={() => { setReturnTab("you"); setView("helper-schedule"); }} />
        <MenuRow icon="wallet-outline" title="Earnings & payouts" detail="Manage earnings, bank details and withdrawals" onPress={() => setView("earnings")} />
        <MenuRow icon="help-circle-outline" title="Help Centre" detail="Helper guidance and common questions" onPress={() => { setReturnTab("you"); setView("help-centre"); }} />
        <MenuRow icon="shield-checkmark-outline" title="Trust and safety" detail="Location, customer privacy and job completion" onPress={() => { setReturnTab("you"); setView("trust-safety"); }} />
        <MenuRow icon="lock-closed-outline" title="Data & privacy" detail="What stays on this device and how to clear it" onPress={() => { setReturnTab("you"); setView("privacy-data"); }} />
        {!helperOnlyAccount ? <View style={styles.modeCard}><View style={styles.modeIcon}><Ionicons name="person-outline" size={21} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={styles.cardTitle}>Customer view</Text><Text style={styles.rowSub}>Return to the customer app.</Text></View><AppButton label="Switch" onPress={() => switchMode("customer")} compact variant="secondary" /></View> : null}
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
  else if (view === "request-chat") body = <RequestChatScreen chat={activeRequestChat} messages={activeRequestChatMessages} loading={requestChatLoading} sending={requestChatSending} currentUserId={currentAuthUserId} onBack={() => setView(requestChatReturnView)} onRefresh={() => { void refreshActiveRequestChat(); }} onSend={sendRequestChatText} onRealtimeMessage={(message) => setActiveRequestChatMessages((previous) => { const index = previous.findIndex((item) => item.id === message.id); if (index < 0) return [...previous,message]; const next = [...previous]; next[index] = message; return next; })} onAcceptPrice={acceptPriceInChat} onCounterPrice={counterPriceInChat}
    allowInitialHelperQuote={state.mode === "helper" && activeRequestChat?.counterpart_role === "customer"
      && activeRequestChat.request_status === "matching"
      && !activeRequestChatMessages.some((message) => message.message_type === "price_offer")} />;
  else if (view === "jobs") body = helperJobs();
  else if (view === "you") body = state.mode === "customer" ? customerYou() : helperYou();
  else if (view === "all-services") body = allServicesScreen();
  else if (view === "compose") body = <ComposeScreen initialServiceId={selectedServiceId} addresses={state.savedAddresses} addressRecords={customerAddressRecords} area={state.area} liveAccount={Boolean(currentAuthUserId)} onBack={goBack} onCreate={createRequest} />;
  else if (view === "routine-compose") body = <RoutineComposeScreen routine={editingRoutine} addresses={state.savedAddresses} liveAccount={Boolean(currentAuthUserId)} onBack={() => { setEditingRoutine(null); goBack(); }} onSave={saveRoutine} />;
  else if (view === "notification-settings") body = <NotificationPreferencesScreen preferences={state.notificationPreferences} onBack={goBack} onChange={(preferences) => { void saveNotificationPreferences(preferences); }} />;
  else if (view === "trust-safety") body = <TrustSafetyScreen onBack={goBack} onContactSupport={openSupport} onCallSupport={() => { void callOfficialSupport(); }} />;
  else if (view === "operations-dashboard") body = <OperationsReviewDashboardScreen queue={reviewQueue} loading={reviewQueueLoading} error={reviewQueueError} onBack={goBack} onRefresh={() => { void loadReviewQueue(); }} onOpenEvidence={openReviewerEvidence} onDecideApplication={(id, decision) => { void decideApplication(id, decision); }} onOpenAdmin={openAdminWorkspace} />;
  else if (view === "admin-services") body = <AdminServicesScreen onBack={goBack} />;
  else if (view === "operations-preview") body = <OperationsPreviewScreen section={operationsSection} onSectionChange={setOperationsSection} requests={state.requests} application={state.helperApplication} supportCases={state.supportCases} onBack={() => { setState((previous) => ({ ...previous, entryCompleted: false })); setView("home"); }} />;
  else if (view === "privacy-data") body = <PrivacyDataScreen authenticated={Boolean(currentAuthUserId)} onBack={goBack} onClear={() => Alert.alert("Reset to sample data?", "This resets only the local demo profile and its sample activity. It does not delete a signed-in online account.", [{ text: "Keep my changes", style: "cancel" }, { text: "Reset preview", style: "destructive", onPress: () => { setState(INITIAL_STATE); setView("home"); setTrackingEnabled(false); setTrackingRequestId(null); setSelectedRequestId(null); } }])} />;
  else if (view === "request-detail" && selectedRequest) body = state.mode === "customer"
    ? <CustomerRequestDetail request={selectedRequest} remote={!selectedRequest.id.startsWith("NH-")} completionCode={completionCodes[selectedRequest.id]?.code} completionCodeExpiresAt={completionCodes[selectedRequest.id]?.expiresAt} completionCodeLoading={completionCodeLoading} onIssueCompletionCode={() => { void issueCompletionCode(selectedRequest); }} onRefreshStatus={(silent) => { void refreshCustomerRequestStatus(selectedRequest, silent); }} onOpenHelperProfile={() => { void openPublicHelperProfile(selectedRequest); }} helper={HELPERS.find((item) => item.id === selectedRequest.helperId)} review={state.reviews.find((item) => item.requestId === selectedRequest.id)} supportCase={state.supportCases.find((item) => item.requestId === selectedRequest.id)} negotiation={priceNegotiations[selectedRequest.id] ?? null} negotiationLoading={priceNegotiationLoading} onRefreshNegotiation={() => { void refreshPriceNegotiation(selectedRequest.id); }} onOpenChat={(offerId) => { void openRequestChat(offerId); }} chatOfferId={requestChats.find((chat) => chat.request_id === selectedRequest.id)?.request_offer_id} onReportIssue={() => openIssueReport(selectedRequest)} onBack={goBack} onDirections={() => openDirections(selectedRequest)} onConfirm={() => confirmCompletion(selectedRequest)} onCancel={() => cancelRequest(selectedRequest)} onReview={() => openReview(selectedRequest)} onSupport={openSupport} onPay={() => { setReturnTab("requests"); setView("payments"); }} onCallHelper={() => { const phone = selectedRequest.helperPhone; if (!phone) return; void Linking.openURL(`tel:${phone}`).catch(() => Alert.alert("Call unavailable", "Your device could not open the phone dialler.")); }} onSafety={() => { setReturnTab("request-detail"); setView("trust-safety"); }} onMakeRoutine={() => { const title = "Weekly " + serviceFor(selectedRequest.serviceId).shortName.toLowerCase(); startRoutineTemplate(selectedRequest.serviceId, title, "Weekly", selectedRequest.address); }} />
    : <HelperJobDetail request={selectedRequest} helper={currentHelper} onBack={goBack} onAccept={() => acceptRequest(selectedRequest)} onDecline={() => declineRequest(selectedRequest.id)} onAdvance={() => advanceJob(selectedRequest)} onShareLocation={() => locateAndShare(selectedRequest)} onStopLocation={() => stopLocationSharing(selectedRequest)} onMoveDemo={() => moveDemoRoute(selectedRequest)} onDirections={() => openDirections(selectedRequest)} onSupport={openSupport} />;
  else if (view === "notifications") body = <NotificationsScreen onBack={goBack} onPreferences={helperOnlyAccount ? undefined : () => { setReturnTab("notifications"); setView("notification-settings"); }} onOpenRequest={(request) => openDetail(request, "notifications")} requests={state.requests} routines={state.routines} preferences={state.notificationPreferences} remoteNotifications={remoteNotifications} loadingRemote={notificationsLoading} onOpenRemote={(notification) => { void openRemoteNotification(notification); }} onMarkAllRead={() => { void markAllRemoteNotificationsRead(); }} />;
  else if (view === "addresses") body = <AddressesScreen
    addresses={state.savedAddresses} records={customerAddressRecords} serviceAreas={customerServiceAreas}
    isLiveCustomer={Boolean(currentAuthUserId && state.mode === "customer")}
    onBack={goBack}
    onAdd={(address) => setState((previous) => ({ ...previous, savedAddresses: [...previous.savedAddresses, address] }))}
    onUpdate={(oldAddress, nextAddress) => setState((previous) => ({ ...previous, savedAddresses: previous.savedAddresses.map((item) => item === oldAddress ? nextAddress : item) }))}
    onSetDefault={(address) => setState((previous) => ({ ...previous, savedAddresses: [address, ...previous.savedAddresses.filter((item) => item !== address)] }))}
    onRemove={(address) => setState((previous) => ({ ...previous, savedAddresses: previous.savedAddresses.filter((item) => item !== address) }))}
    onSaveRemote={persistCustomerAddress} onSetDefaultRemote={makeCustomerAddressDefault} onRemoveRemote={removeCustomerAddress}
  />;
  else if (view === "profile-edit") body = <ProfileEditScreen
    name={displayPersonName(state.customerName)} email={state.email} phone={state.phone}
    isLiveCustomer={Boolean(currentAuthUserId && state.mode === "customer")}
    onBack={goBack}
    onSave={async (name, email, phone) => {
      if (currentAuthUserId && state.mode === "customer") {
        const result = await updateMyCustomerProfile({ displayName: name, email, phone });
        setState((previous) => ({ ...previous, customerName: result.display_name, phone: result.phone_e164 ?? "" }));
        setView("you");
        if (result.emailChangeRequested) {
          Alert.alert("Confirm your new email", "Your name and phone were saved. Supabase has sent a confirmation message to " + result.pendingEmail + ". Your sign-in email stays the same until you confirm it.");
        } else {
          Alert.alert("Profile updated", "Your name and phone have been saved to your account.");
        }
      } else {
        setState((previous) => ({ ...previous, customerName: name, email, phone }));
        setView("you");
      }
    }}
  />;
  else if (view === "helper-profile-edit") body = <HelperProfileEditScreen helper={helperProfileForEditing} isLiveApproved={isApprovedHelperProfile} onBack={goBack} onSave={async (profile) => {
    if (isApprovedHelperProfile) {
      if (!currentAuthUserId) throw new Error("Sign in again before updating your approved helper profile.");
      const saved = await updateApprovedHelperProfile({ fullName: profile.name, specialty: profile.specialty, services: profile.services, areas: profile.areas });
      setState((previous) => ({
        ...previous,
        helperApplication: previous.helperApplication ? {
          ...previous.helperApplication,
          fullName: saved.full_name,
          specialty: saved.specialty ?? profile.specialty,
          services: saved.services,
          areas: saved.areas,
        } : previous.helperApplication,
        helperProfile: { ...currentHelper, ...profile },
      }));
      void refreshLiveHelperWork();
      setView("you");
      Alert.alert("Work profile updated", "Your name, work description, services and work areas have been saved to your approved helper profile. Your updated services and coverage will be used for matching.");
      return;
    }
    setState((previous) => ({ ...previous, helperProfile: { ...currentHelper, ...profile } }));
    setView("you");
    Alert.alert("Work profile updated", "Your local helper preview profile has been saved.");
  }} />;
  else if (view === "application-status" && state.helperApplication) body = <HelperApplicationStatusScreen application={state.helperApplication} onBack={goBack} onEdit={() => setView("helper-application-edit")} onOpenCustomer={() => switchMode("customer")} onOpenHelperWorkspace={openApprovedHelperWorkspace} onRefresh={() => { void refreshHelperApplicationStatus(); }} />;
  else if (view === "helper-application-edit") body = <HelperApplicationEditScreen application={state.helperApplication ?? { fullName: displayPersonName(state.customerName), email: state.email, phone: state.phone, whatsappPhone: state.phone, services: [], areas: [], available: true, verificationConsent: false, status: "pending", submittedAt: new Date().toISOString() }} onBack={goBack} onSubmit={submitSignedInHelperApplication} />;
  else if (view === "helper-public-profile") body = <PublicHelperProfileScreen profile={publicHelperProfile} loading={publicHelperProfileLoading} fallbackName={selectedRequest?.helperName ?? "Your helper"} onBack={() => setView("request-detail")} />;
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
        Alert.alert("Couldn't save working hours", backendErrorMessage(error, "Please try again."));
      }
    })();
  }} />;
  else if (view === "payments") body = <PaymentsScreen request={state.requests.find((item) => item.id === selectedRequestId) ?? null} onBack={goBack} onPaid={() => { void (async () => { try { const rows = await getCustomerRequests(); const latest = rows.find((item) => item.id === selectedRequestId); if (latest) patchRequest(latest.id, mapRemoteCustomerRequest(latest)); } catch { /* The next screen refresh will reload the latest payment state. */ } setView("request-detail"); })(); }} onHelp={() => { setReturnTab("payments"); setView("help-centre"); }} />;
  else if (view === "earnings") body = <EarningsScreen showBack={false} onBack={goBack} onHelp={() => { setReturnTab("earnings"); setView("help-centre"); }} />;
  else if (view === "helper-support") body = <HelperSupportScreen onBack={goBack} currentUserId={currentAuthUserId} />;
  else if (view === "password-reset") body = <PasswordResetScreen onSubmit={finishPasswordReset} onCancel={() => setView("home")} />;
  else if (view === "help-centre") body = <HelpCentreScreen mode={state.mode} cases={state.supportCases} onBack={goBack} onContact={openSupport} onOpenCase={(caseId) => { setActiveSupportCaseId(caseId); setReturnTab("help-centre"); setView(state.mode === "helper" ? "helper-support" : "inbox"); }} onCall={() => { void callOfficialSupport(); }} />;

  if (helperOnlyAccount && currentAuthUserId && state.mode !== "helper") {
    return <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]}><StatusBar barStyle="dark-content" /><View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.loadingTitle}>Opening helper workspace…</Text></View></View>;
  }
  if (helperOnlyAccount && currentAuthUserId && !helperOnlyViews.includes(view)) {
    return <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]}><StatusBar barStyle="dark-content" /><Animated.View style={[styles.screenTransition, { opacity: screenOpacity, transform: [{ translateY: screenTranslate }] }]}>{helperHome()}</Animated.View></View>;
  }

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
      onGoogleAccess={completeGoogleAccess}
      onRequestPasswordReset={requestPasswordReset}
      onExploreDemo={exploreCustomerDemo}
      onOperationsPreview={openOperationsDashboard}
      onHelperDemo={previewApprovedHelperDemo}
      
            
      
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

function HelperSupportScreen({ onBack, currentUserId }: { onBack: () => void; currentUserId: string | null }) {
  const [data, setData] = useState<RemoteHelperSupportData>({ cases: [], messages: [] });
  const [loading, setLoading] = useState(true);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [showNewCase, setShowNewCase] = useState(false);
  const [category, setCategory] = useState("general_support");
  const [newMessage, setNewMessage] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const next = await getMyHelperSupport();
      setData(next);
      setSelectedCaseId((current) => current && next.cases.some((item) => item.id === current) ? current : next.cases[0]?.id ?? null);
    } catch (error) {
      if (!quiet) Alert.alert("Support inbox unavailable", backendErrorMessage(error, "Please check your connection and try again."));
    } finally { if (!quiet) setLoading(false); }
  };
  useEffect(() => { void refresh(); const timer = setInterval(() => { void refresh(true); }, 20000); return () => clearInterval(timer); }, []);
  const selected = data.cases.find((item) => item.id === selectedCaseId) ?? null;
  const selectedMessages = selected ? data.messages.filter((item) => item.case_id === selected.id) : [];
  const closed = selected ? ["closed", "resolved"].includes(selected.status.toLowerCase()) : false;
  const submitCase = async () => {
    if (busy) return;
    if (newMessage.trim().length < 10) { Alert.alert("Add more detail", "Describe the issue using at least 10 characters."); return; }
    setBusy(true);
    try {
      const result = await createHelperSupportCase({ category, message: newMessage.trim(), priority: "normal" });
      setNewMessage(""); setShowNewCase(false); setSelectedCaseId(result.id);
      await refresh(true);
      Alert.alert("Support case created", "Your message has been added to the secure helper support queue.");
    } catch (error) { Alert.alert("Support case not created", backendErrorMessage(error, "Please try again.")); }
    finally { setBusy(false); }
  };
  const sendReply = async () => {
    if (!selected || busy || closed || !reply.trim()) return;
    setBusy(true);
    try { await sendHelperSupportMessage(selected.id, reply.trim()); setReply(""); await refresh(true); }
    catch (error) { Alert.alert("Message not sent", backendErrorMessage(error, "Please refresh and try again.")); }
    finally { setBusy(false); }
  };
  return <View style={styles.flex}>
    <BackHeader title="Helper support" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={{ gap: 6, marginBottom: 14 }}>
        <Text style={styles.formTitle}>How can we help?</Text>
        <Text style={styles.formSubtitle}>Create a private support case or continue a conversation with the Neighbourhood Help team. Your case is linked to your helper account.</Text>
      </View>
      <AppButton label={showNewCase ? "Close new case form" : "Create a support case"} icon={showNewCase ? "close" : "add-circle-outline"} variant={showNewCase ? "secondary" : "primary"} onPress={() => setShowNewCase((value) => !value)} />
      {showNewCase ? <View style={[styles.detailCard, { marginTop: 12, gap: 10 }]}>
        <Text style={styles.sectionTitle}>What is this about?</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
          {[{id:"general_support",label:"General"},{id:"payment_issue",label:"Payments"},{id:"job_issue",label:"My job"},{id:"identity_verification",label:"Verification"},{id:"safety_concern",label:"Safety"},{id:"account_access",label:"Account"}].map((item) => <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ selected: category === item.id }} onPress={() => setCategory(item.id)} style={{ borderWidth: 1, borderColor: category === item.id ? C.primary : C.line, backgroundColor: category === item.id ? C.primarySoft : C.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 9 }}><Text style={{ color: category === item.id ? C.primary : C.secondary, fontSize: 12, fontWeight: "700" }}>{item.label}</Text></Pressable>)}
        </View>
        <TextInput accessibilityLabel="Describe your support issue" value={newMessage} onChangeText={setNewMessage} placeholder="Tell us what happened and how we can help…" placeholderTextColor={C.subtle} multiline style={[styles.textInput, { minHeight: 110, textAlignVertical: "top" }]} />
        <AppButton label={busy ? "Submitting…" : "Submit support case"} loading={busy} disabled={busy || newMessage.trim().length < 10} onPress={() => { void submitCase(); }} />
      </View> : null}
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 18, marginBottom: 10 }}>
        <Text style={styles.sectionTitle}>Your support history</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh support history" onPress={() => { void refresh(); }} style={styles.iconButton}><Ionicons name="refresh-outline" size={18} color={C.primary} /></Pressable>
      </View>
      {loading && !data.cases.length ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your support history…</Text></View> : data.cases.length ? data.cases.map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === selectedCaseId }} onPress={() => setSelectedCaseId(item.id)} style={[styles.supportCaseCard, { marginBottom: 8, borderColor: item.id === selectedCaseId ? C.primary : C.line }]}>
        <View style={{ flex: 1, gap: 3 }}><Text style={styles.rowTitle}>{item.category.replaceAll("_", " ")}</Text><Text style={styles.rowSub}>{new Date(item.created_at).toLocaleDateString()} · {item.status.replaceAll("_", " ")}</Text></View><Ionicons name={item.id === selectedCaseId ? "radio-button-on" : "chevron-forward"} size={18} color={C.primary} />
      </Pressable>) : <View style={styles.messageEmptyCard}><Text style={styles.cardTitle}>No support cases yet</Text><Text style={styles.cardSub}>When you contact support, your case and replies will appear here.</Text></View>}
      {selected ? <View style={[styles.detailCard, { marginTop: 12, gap: 10 }]}>
        <Text style={styles.sectionTitle}>Case conversation</Text>
        <Text style={styles.smallMuted}>Status: {selected.status.replaceAll("_", " ")}</Text>
        {selectedMessages.length ? selectedMessages.map((item) => <View key={item.id} style={{ alignSelf: item.author_id === currentUserId ? "flex-end" : "flex-start", maxWidth: "90%", backgroundColor: item.author_id === currentUserId ? C.primarySoft : C.surfaceMuted, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 11, gap: 4 }}><Text style={styles.cardSub}>{item.author_id === currentUserId ? "You" : "Neighbourhood Help support"}</Text><Text style={{ color: C.ink, fontSize: 13, lineHeight: 19 }}>{item.body}</Text><Text style={styles.smallMuted}>{new Date(item.created_at).toLocaleString()}</Text></View>) : <Text style={styles.cardSub}>Your first message has been recorded.</Text>}
        {closed ? <Text style={styles.formFootnote}>This case is closed. Create a new support case to contact the team again.</Text> : <>
          <TextInput accessibilityLabel="Reply to helper support" value={reply} onChangeText={setReply} placeholder="Write a reply…" placeholderTextColor={C.subtle} multiline style={[styles.textInput, { minHeight: 80, textAlignVertical: "top" }]} />
          <AppButton label={busy ? "Sending…" : "Send reply"} icon="send" loading={busy} disabled={busy || !reply.trim()} onPress={() => { void sendReply(); }} />
        </>}
      </View> : null}
    </ScrollView>
  </View>;
}

function HelpCentreScreen({ mode, cases, onBack, onContact, onCall, onOpenCase }: { mode: "customer" | "helper"; cases: SupportCase[]; onBack: () => void; onContact: () => void; onCall: () => void; onOpenCase: (caseId: string) => void }) {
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
    { category: "Helpers & safety", q: "How do I receive requests?", a: "Your account and identity application must be approved by an admin. You must also be available, within capacity and approved for the requested service before matching offers you jobs." },
    { category: "Helpers & safety", q: "Does submitting an application make me approved?", a: "No. Your application and identity images are sent to an admin for review. You cannot receive real jobs until an admin approves your application." },
    { category: "My account", q: "Can I control when I work?", a: "Use the availability switch to go online or offline. Your approved services, verification state and current job capacity are checked before matching offers are sent." },
    { category: "My account", q: "How do I progress an accepted job?", a: "Use the job actions to mark that you are heading out, start work and mark the work ready for customer confirmation. The customer then checks the service and provides the private completion code." },
    { category: "Payments", q: "When will I receive my earnings?", a: "Your wallet is credited only after Paystack confirms a completed customer payment. Add and verify a Nigerian bank account, then withdraw your available balance. Transfers require active Paystack transfer access and sufficient business balance." },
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
  const liveSupportCases = cases.filter((item) => /^[0-9a-f-]{36}$/i.test(item.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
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
      {liveSupportCases.length ? <View style={{ marginTop: 16, gap: 9 }}><Text style={styles.opsSectionTitle}>Your support requests</Text>{liveSupportCases.map((item) => <Pressable key={item.id} accessibilityRole="button" onPress={() => onOpenCase(item.id)} style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 14, gap: 6 }}><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}><Text style={{ color: C.ink, fontSize: 14, fontWeight: "700", flex: 1 }}>{item.category.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}</Text><View style={{ borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: item.status === "closed" ? C.surfaceMuted : C.primarySoft }}><Text style={{ color: item.status === "closed" ? C.secondary : C.primary, fontSize: 11, fontWeight: "700", textTransform: "capitalize" }}>{item.status}</Text></View></View><Text style={{ color: C.secondary, fontSize: 12 }}>Opened {new Date(item.createdAt).toLocaleDateString("en-NG")} · Tap to view conversation</Text></Pressable>)}</View> : null}
      <AppButton label="Call official support" icon="call-outline" variant="secondary" onPress={onCall} />
      <AppButton label="Message support" icon="chatbubble-ellipses-outline" onPress={onContact} />
      <Text style={styles.formFootnote}>Payment is not requested until the service is completed and you confirm it. SMS and Google sign-in require their provider setup. Helper earnings are credited after Paystack confirms the customer payment. Withdrawals require a verified bank account and active Paystack transfer access.</Text>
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
      setNotice(backendErrorMessage(error, "We could not load your service total. Please refresh."));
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
      setNotice(backendErrorMessage(error, "We could not verify the payment yet. Do not pay again; try checking the same payment status."));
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
      setNotice(backendErrorMessage(error, "We could not recover the saved checkout yet. Do not start another payment."));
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
          setNotice(backendErrorMessage(error, "We could not open secure checkout. Your request has not been marked paid. Refresh the status before trying again."));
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
        } catch (error) { setNotice(backendErrorMessage(error, "Your estimate decision could not be saved. Refresh and try again.")); }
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
  const [wallet, setWallet] = useState<HelperPayoutWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"banks" | "verify" | "save" | "withdraw" | null>(null);
  const [notice, setNotice] = useState("");
  const [bankFormOpen, setBankFormOpen] = useState(false);
  const [bankListOpen, setBankListOpen] = useState(false);
  const [banks, setBanks] = useState<HelperPayoutBank[]>([]);
  const [bankSearch, setBankSearch] = useState("");
  const [selectedBank, setSelectedBank] = useState<HelperPayoutBank | null>(null);
  const [accountNumber, setAccountNumber] = useState("");
  const [verifiedAccountName, setVerifiedAccountName] = useState("");
  const [confirmOwnership, setConfirmOwnership] = useState(false);

  const money = (minor: number | null | undefined, currency = "NGN") => {
    const amount = Number(minor ?? 0) / 100;
    try { return new Intl.NumberFormat("en-NG", { style: "currency", currency }).format(amount); }
    catch { return `${currency} ${amount.toFixed(2)}`; }
  };

  const loadWallet = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const result = await getHelperPayoutWallet();
      setWallet(result);
      if (!silent) setNotice("");
    } catch (error) {
      setNotice(backendErrorMessage(error, "Your earnings could not be loaded. Check your connection and try again."));
    } finally { setLoading(false); }
  };

  useEffect(() => { void loadWallet(); }, []);

  const openBankForm = async () => {
    setBankFormOpen(true);
    setNotice("");
    if (banks.length) return;
    setBusy("banks");
    try {
      const result = await getHelperPayoutBanks();
      setBanks(result.banks);
      if (!result.banks.length) setNotice("The bank list is unavailable right now. Please try again shortly.");
    } catch (error) {
      setNotice(backendErrorMessage(error, "We could not load the bank list. Please try again."));
    } finally { setBusy(null); }
  };

  const verifyBankAccount = async () => {
    if (!selectedBank || !/^\d{10}$/.test(accountNumber.trim())) {
      setNotice("Choose your bank and enter the 10-digit account number.");
      return;
    }
    setBusy("verify"); setNotice(""); setVerifiedAccountName(""); setConfirmOwnership(false);
    try {
      const result = await resolveHelperPayoutBankAccount(accountNumber.trim(), selectedBank.code);
      setVerifiedAccountName(result.account_name);
    } catch (error) {
      setNotice(backendErrorMessage(error, "We could not verify this account. Check the bank and account number."));
    } finally { setBusy(null); }
  };

  const saveBankAccount = async () => {
    if (!selectedBank || !verifiedAccountName || !confirmOwnership) {
      setNotice("Verify the account name and confirm that the account belongs to you.");
      return;
    }
    setBusy("save"); setNotice("");
    try {
      await saveHelperPayoutBankAccount(accountNumber.trim(), selectedBank.code, selectedBank.name, true);
      setBankFormOpen(false); setAccountNumber(""); setSelectedBank(null); setVerifiedAccountName(""); setConfirmOwnership(false);
      await loadWallet(true);
      setNotice("Your verified bank account has been saved for withdrawals.");
    } catch (error) {
      setNotice(backendErrorMessage(error, "Your bank account could not be saved. Please try again."));
    } finally { setBusy(null); }
  };

  const beginWithdrawal = () => {
    if (!wallet?.payout_account || wallet.available_minor <= 0 || wallet.pending_withdrawal_minor > 0 || busy) return;
    const amount = money(wallet.available_minor, wallet.currency);
    Alert.alert("Confirm withdrawal", `Withdraw ${amount} to ${wallet.payout_account.bank_name}, account ending ${wallet.payout_account.account_number_last4}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Withdraw", onPress: () => { void (async () => {
        setBusy("withdraw"); setNotice("");
        try {
          const result = await withdrawHelperPayout();
          await loadWallet(true);
          setNotice(result.message ?? "Your withdrawal request has been sent to Paystack.");
        } catch (error) {
          await loadWallet(true);
          setNotice(backendErrorMessage(error, "Your withdrawal could not be started. Please try again."));
        } finally { setBusy(null); }
      })(); } },
    ]);
  };

  const filteredBanks = banks.filter((bank) => `${bank.name} ${bank.code}`.toLowerCase().includes(bankSearch.trim().toLowerCase()));
  const account = wallet?.payout_account ?? null;
  const canWithdraw = Boolean(account && wallet && wallet.available_minor > 0 && wallet.pending_withdrawal_minor === 0);

  return <View style={styles.flex}>
    {showBack ? <BackHeader title="Earnings & payouts" onBack={onBack} /> : null}
    <ScrollView contentContainerStyle={showBack ? styles.subPageContent : styles.scrollContent} keyboardShouldPersistTaps="handled">
      {!showBack ? <ScreenHeading title="Earnings" subtitle="Track what you have earned and withdraw available money to your bank account." /> : null}
      <View style={[styles.placeholderHero, { alignItems: "flex-start", marginBottom: 13 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={styles.placeholderIcon}><Ionicons name="wallet-outline" size={24} color={C.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.placeholderTitle}>Your helper wallet</Text>
            <Text style={styles.placeholderSub}>Only completed jobs with confirmed customer payments count as earnings.</Text>
          </View>
        </View>
      </View>

      {loading && !wallet ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your earnings…</Text></View> : null}
      {wallet ? <>
        <View style={[styles.detailCard, { borderColor: C.primary, gap: 5 }]}>
          <Text style={styles.smallMuted}>AVAILABLE TO WITHDRAW</Text>
          <Text style={{ color: C.ink, fontSize: 31, fontWeight: "900", letterSpacing: -0.7 }}>{money(wallet.available_minor, wallet.currency)}</Text>
          <Text style={styles.cardSub}>This is your confirmed helper balance that is not already in a withdrawal.</Text>
          <AppButton label={busy === "withdraw" ? "Sending withdrawal…" : wallet.available_minor > 0 ? `Withdraw ${money(wallet.available_minor, wallet.currency)}` : "No available balance yet"} icon="arrow-up-circle-outline" loading={busy === "withdraw"} disabled={!canWithdraw || busy !== null} onPress={beginWithdrawal} />
          {wallet.pending_withdrawal_minor > 0 ? <Text style={styles.formFootnote}>A withdrawal is still processing. Your reserved amount will return to available balance if Paystack cannot complete it.</Text> : null}
        </View>

        <View style={styles.opsMetricGrid}>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{money(wallet.total_earned_minor, wallet.currency)}</Text><Text style={styles.opsMetricLabel}>Total earned</Text></View>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{money(wallet.pending_withdrawal_minor, wallet.currency)}</Text><Text style={styles.opsMetricLabel}>Processing</Text></View>
          <View style={styles.opsMetricCard}><Text style={styles.opsMetricValue}>{money(wallet.withdrawn_minor, wallet.currency)}</Text><Text style={styles.opsMetricLabel}>Withdrawn</Text></View>
        </View>

        <View style={styles.detailCard}>
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>Bank account</Text>
            <Pressable onPress={() => { void openBankForm(); }}><Text style={styles.sectionAction}>{account ? "Change" : "Add account"}</Text></Pressable>
          </View>
          {account ? <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}>
            <View style={styles.placeholderIcon}><Ionicons name="business-outline" size={21} color={C.primary} /></View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.rowTitle}>{account.bank_name}</Text>
              <Text style={styles.rowSub}>{account.account_name}</Text>
              <Text style={styles.smallMuted}>Account ending {account.account_number_last4}</Text>
            </View>
            <Ionicons name="checkmark-circle" size={20} color={C.primary} />
          </View> : <>
            <Text style={styles.cardSub}>Add a verified Nigerian bank account to receive your withdrawals.</Text>
            <AppButton label="Add bank account" icon="add-circle-outline" onPress={() => { void openBankForm(); }} disabled={busy !== null} />
          </>}
        </View>

        {bankFormOpen ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Set up bank withdrawals</Text>
          <Text style={styles.cardSub}>Choose your bank and verify the account name before saving. Your full account number is sent securely to Paystack and is not stored in this app's payout table.</Text>
          <Text style={styles.opsCardTitle}>Bank</Text>
          <Pressable style={styles.locationAction} onPress={() => setBankListOpen((value) => !value)}>
            <Ionicons name="business-outline" size={17} color={C.primary} />
            <Text style={styles.locationActionText}>{selectedBank?.name ?? "Choose your bank"}</Text>
            <Ionicons name="chevron-down" size={17} color={C.primary} />
          </Pressable>
          {bankListOpen ? <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 13, padding: 8, marginBottom: 10 }}>
            <NativeTextInput value={bankSearch} onChangeText={setBankSearch} placeholder="Search banks" placeholderTextColor={C.subtle} style={styles.textInput} />
            <ScrollView nestedScrollEnabled style={{ maxHeight: 190 }} keyboardShouldPersistTaps="handled">
              {filteredBanks.map((bank) => <Pressable key={bank.code} onPress={() => { setSelectedBank(bank); setBankListOpen(false); setVerifiedAccountName(""); setConfirmOwnership(false); }} style={{ paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <Text style={styles.rowTitle}>{bank.name}</Text><Text style={styles.smallMuted}>{bank.code}</Text>
              </Pressable>)}
              {!filteredBanks.length ? <Text style={styles.cardSub}>No matching bank found.</Text> : null}
            </ScrollView>
          </View> : null}
          <Text style={styles.opsCardTitle}>10-digit account number</Text>
          <NativeTextInput value={accountNumber} onChangeText={(value) => { setAccountNumber(value.replace(/\D/g, "").slice(0, 10)); setVerifiedAccountName(""); setConfirmOwnership(false); }} keyboardType="number-pad" maxLength={10} placeholder="Enter account number" placeholderTextColor={C.subtle} style={styles.textInput} />
          <AppButton label={busy === "verify" ? "Verifying account…" : "Verify account name"} icon="shield-checkmark-outline" loading={busy === "verify"} disabled={busy !== null || !selectedBank || accountNumber.length !== 10} onPress={() => { void verifyBankAccount(); }} />
          {verifiedAccountName ? <View style={styles.noticeBox}>
            <Ionicons name="checkmark-circle" size={18} color={C.primary} />
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.noticeText}>Verified account name</Text>
              <Text style={styles.rowTitle}>{verifiedAccountName}</Text>
            </View>
          </View> : null}
          {verifiedAccountName ? <Pressable onPress={() => setConfirmOwnership((value) => !value)} style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 12 }}>
            <Ionicons name={confirmOwnership ? "checkbox" : "square-outline"} size={21} color={C.primary} />
            <Text style={styles.cardSub}>I confirm this bank account belongs to me and is where I want to receive my earnings.</Text>
          </Pressable> : null}
          <AppButton label={busy === "save" ? "Saving bank account…" : "Save bank account"} icon="checkmark-circle-outline" loading={busy === "save"} disabled={busy !== null || !verifiedAccountName || !confirmOwnership} onPress={() => { void saveBankAccount(); }} />
          <AppButton label="Cancel" variant="secondary" disabled={busy !== null} onPress={() => { setBankFormOpen(false); setBankListOpen(false); setNotice(""); }} />
        </View> : null}

        <Text style={styles.opsSectionTitle}>Recent earnings</Text>
        {wallet.recent_earnings.length ? wallet.recent_earnings.map((item) => <View key={item.request_id} style={styles.futureListRow}>
          <Ionicons name="briefcase-outline" size={17} color={C.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.rowTitle}>Completed service</Text>
            <Text style={styles.smallMuted}>{new Date(item.created_at).toLocaleDateString()} · {item.status === "pending" ? "Available" : item.status === "processing" ? "In withdrawal" : item.status === "paid" ? "Withdrawn" : item.status}</Text>
          </View>
          <Text style={styles.rowTitle}>{money(item.net_minor, item.currency)}</Text>
        </View>) : <Text style={styles.cardSub}>Your confirmed job earnings will appear here after a customer payment is verified.</Text>}

        <Text style={[styles.opsSectionTitle, { marginTop: 20 }]}>Withdrawal history</Text>
        {wallet.recent_withdrawals.length ? wallet.recent_withdrawals.map((item) => <View key={item.id} style={styles.futureListRow}>
          <Ionicons name={item.status === "paid" ? "checkmark-circle-outline" : "time-outline"} size={17} color={C.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.rowTitle}>{item.status === "paid" ? "Paid to bank" : item.status === "processing" ? "Processing with Paystack" : item.status === "reversed" ? "Transfer reversed" : "Transfer not completed"}</Text>
            <Text style={styles.smallMuted}>{new Date(item.created_at).toLocaleString()} · Ref {item.provider_reference.slice(0, 12)}</Text>
          </View>
          <Text style={styles.rowTitle}>{money(item.amount_minor, item.currency)}</Text>
        </View>) : <Text style={styles.cardSub}>Your withdrawals will appear here.</Text>}
      </> : null}

      {notice ? <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <AppButton label="Refresh earnings" icon="refresh-outline" variant="secondary" disabled={loading || busy !== null} onPress={() => { void loadWallet(); }} />
      <AppButton label="Visit Help Centre" variant="secondary" icon="help-circle-outline" onPress={onHelp} />
      <Text style={styles.formFootnote}>Withdrawals are sent through Paystack and remain pending until Paystack confirms their final status. Transfers also depend on Neighbourhood Help's Paystack transfer access and available Paystack balance.</Text>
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
    catch (error) { Alert.alert("Privacy requests unavailable", backendErrorMessage(error, "Please try again.")); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, [authenticated]);
  const exportData = async () => {
    setBusy("export");
    try {
      const result = await requestMyDataExport("Customer requested an account data export.");
      setRequests((previous) => [result.request, ...previous.filter((item) => item.id !== result.request.id)]);
      await Share.share({ title: "Neighbourhood Help data export", message: JSON.stringify(result.export, null, 2) });
    } catch (error) { Alert.alert("Export not ready", backendErrorMessage(error, "Please verify your email and try again.")); }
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
      } catch (error) { Alert.alert("Request not submitted", backendErrorMessage(error, "Please try again.")); }
      finally { setBusy(null); }
    })(); } },
  ]);
  const cancelRequest = (request: RemotePrivacyRequest) => Alert.alert("Cancel privacy request?", "This cancels only the pending request. A completed export cannot be recalled.", [
    { text: "Keep request", style: "cancel" },
    { text: "Cancel request", style: "destructive", onPress: () => { void (async () => {
      setBusy(request.id);
      try { await cancelMyPrivacyRequest(request.id); await refresh(); }
      catch (error) { Alert.alert("Could not cancel", backendErrorMessage(error, "Please try again.")); }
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

function HelperApplicationEditScreen({ application, onBack, onSubmit }: {
  application: HelperApplicationDraft;
  onBack: () => void;
  onSubmit: (next: HelperApplicationDraft, ninImageUri: string, additionalDocumentUri?: string) => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const [fullName, setFullName] = useState(application.fullName);
  const [email, setEmail] = useState(application.email);
  const [phone, setPhone] = useState(application.phone);
  const [whatsappPhone, setWhatsappPhone] = useState(application.whatsappPhone || application.phone);
  const [services, setServices] = useState(application.services);
  const [areas, setAreas] = useState(application.areas);
  const [available, setAvailable] = useState(application.available);
  const [consent, setConsent] = useState(application.verificationConsent);
  const [ninImageUri, setNinImageUri] = useState<string | null>(null);
  const [additionalDocumentUri, setAdditionalDocumentUri] = useState<string | null>(null);
  const [existingEvidence, setExistingEvidence] = useState<Array<{ kind: string; review_state?: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [areaSearch, setAreaSearch] = useState("");
  const [areaSearchMessage, setAreaSearchMessage] = useState("");
  const [formError, setFormError] = useState("");
  const applicationDetailsLocked = ["submitted", "under_review"].includes(application.remoteStatus ?? "");
  const approved = application.remoteStatus === "approved";
  const stepLabels = ["Your details", "Identity", "Services", "Coverage", "Review"];
  const hasUsableNinEvidence = existingEvidence.some((item) => item.kind === "identity_front" && item.review_state !== "rejected");
  const hasUsableAdditionalEvidence = existingEvidence.some((item) => item.kind === "identity_back" && item.review_state !== "rejected");

  useEffect(() => {
    let mounted = true;
    void getMyHelperEvidence().then((items) => { if (mounted) setExistingEvidence(items); }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  const toggle = (values: string[], value: string, setter: (items: string[]) => void) => {
    setter(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };

  const normalizePhone = (value: string) => {
    let digits = value.replace(/\D/g, "");
    if (digits.startsWith("234")) digits = digits.slice(3);
    if (digits.startsWith("0")) digits = digits.slice(1);
    return /^[789]\d{9}$/.test(digits) ? "+234" + digits : "";
  };

  const pickDocumentImage = async (target: "nin" | "additional", source: "camera" | "library") => {
    try {
      const permission = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Permission needed", source === "camera" ? "Allow camera access to photograph the document." : "Allow photo access to choose a document image.");
        return;
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: false, quality: 0.85 };
      const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]?.uri) return;
      if (target === "nin") setNinImageUri(result.assets[0].uri);
      else setAdditionalDocumentUri(result.assets[0].uri);
      setFormError("");
    } catch {
      Alert.alert("Couldn't open your images", "Check your phone permissions and try again.");
    }
  };

  const addWorkArea = () => {
    const name = areaSearch.trim().replace(/\s+/g, " ");
    if (name.length < 2) { setAreaSearchMessage("Enter a neighbourhood or town name."); return; }
    if (name.length > 80) { setAreaSearchMessage("Keep each working area under 80 characters."); return; }
    if (areas.some((area) => area.trim().toLowerCase() === name.toLowerCase())) {
      setAreaSearchMessage("That working area is already on your list.");
      return;
    }
    if (areas.length >= 30) { setAreaSearchMessage("You can add up to 30 working areas."); return; }
    setAreas((previous) => [...previous, name]);
    setAreaSearch("");
    setAreaSearchMessage(name + " added to your working areas.");
  };

  const toggleWorkArea = (area: string) => {
    setAreas((previous) => previous.some((item) => item.toLowerCase() === area.toLowerCase())
      ? previous.filter((item) => item.toLowerCase() !== area.toLowerCase())
      : previous.length < 30 ? [...previous, area] : previous);
  };

  const continueStep = () => {
    setFormError("");
    if (step === 0) {
      if (!fullName.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !normalizePhone(phone) || !normalizePhone(whatsappPhone)) {
        setFormError("Add your full legal name, valid email address, phone number and WhatsApp number to continue."); return;
      }
      setPhone(normalizePhone(phone)); setWhatsappPhone(normalizePhone(whatsappPhone));
    }
    if (step === 1) {
      if (!ninImageUri && !hasUsableNinEvidence) { setFormError("Upload a clear photo of your NIN card before continuing."); return; }
    }
    if (step === 2 && !services.length) { setFormError("Choose at least one service you can confidently provide."); return; }
    if (step === 3 && !areas.length) { setFormError("Choose at least one neighbourhood you can cover."); return; }
    if (step < 4) setStep((value) => Math.min(4, value + 1));
    else {
      if (!consent) { setFormError("Please confirm that you agree to the secure manual identity review."); return; }
      setSubmitting(true);
      void onSubmit({
        ...application,
        fullName: fullName.trim(), email: email.trim().toLowerCase(),
        phone: normalizePhone(phone), whatsappPhone: normalizePhone(whatsappPhone),
        services, areas, available, verificationConsent: true,
        status: "pending", submittedAt: new Date().toISOString(),
      }, ninImageUri ?? "", additionalDocumentUri ?? undefined)
        .catch((error) => setFormError(backendErrorMessage(error, "Your application could not be submitted. Please try again.")))
        .finally(() => setSubmitting(false));
    }
  };

  const uploadCard = (title: string, detail: string, uri: string | null, target: "nin" | "additional", required: boolean, alreadyUploaded: boolean) => (
    <View style={styles.helperWizardUploadCard}>
      <View style={styles.helperWizardUploadTop}>
        <View style={styles.helperWizardUploadIcon}><Ionicons name={target === "nin" ? "card-outline" : "document-attach-outline"} size={20} color={C.primary} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{title} {required ? <Text style={{ color: C.danger }}>*</Text> : <Text style={styles.smallMuted}>(optional)</Text>}</Text>
          <Text style={styles.smallMuted}>{detail}</Text>
        </View>
        <View style={[styles.helperWizardDocStatus, (uri || alreadyUploaded) && styles.helperWizardDocStatusDone]}>
          <Text style={[styles.helperWizardDocStatusText, (uri || alreadyUploaded) && styles.helperWizardDocStatusTextDone]}>{uri ? "READY" : alreadyUploaded ? "ON FILE" : "NOT ADDED"}</Text>
        </View>
      </View>
      {uri ? <View style={styles.helperWizardImagePreview}><Image source={{ uri }} style={styles.helperWizardPreviewImage} resizeMode="cover" /><View style={{ flex: 1 }}><Text style={styles.cardTitle}>Image selected</Text><Text style={styles.smallMuted}>This image will be uploaded privately when you submit.</Text><Pressable onPress={() => target === "nin" ? setNinImageUri(null) : setAdditionalDocumentUri(null)}><Text style={styles.helperWizardRemove}>Remove image</Text></Pressable></View></View> : alreadyUploaded ? <View style={styles.helperWizardOnFile}><Ionicons name="checkmark-circle" size={19} color={C.primary} /><Text style={styles.smallMuted}>A document of this type is already attached to your application.</Text></View> : null}
      <View style={styles.helperWizardUploadActions}>
        <Pressable disabled={approved} onPress={() => { void pickDocumentImage(target, "camera"); }} style={styles.helperWizardUploadButton}><Ionicons name="camera-outline" size={16} color={C.primary} /><Text style={styles.helperWizardUploadButtonText}>Take photo</Text></Pressable>
        <Pressable disabled={approved} onPress={() => { void pickDocumentImage(target, "library"); }} style={styles.helperWizardUploadButton}><Ionicons name="image-outline" size={16} color={C.primary} /><Text style={styles.helperWizardUploadButtonText}>Choose image</Text></Pressable>
      </View>
    </View>
  );

  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Become a helper" onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <View style={styles.helperWizardHero}>
        <View style={styles.helperWizardHeroIcon}><Ionicons name="briefcase-outline" size={23} color={C.primaryDark} /></View>
        <Text style={styles.helperWizardEyebrow}>NEIGHBOURHOOD HELP · PROVIDER SETUP</Text>
        <Text style={styles.helperWizardHeroTitle}>Let's get you ready to earn.</Text>
        <Text style={styles.helperWizardHeroText}>A few guided steps help us understand what you offer, where you work and verify your identity before customers can book you.</Text>
      </View>
      <View style={styles.helperWizardProgressCard}>
        <View style={styles.helperWizardProgressMeta}><Text style={styles.helperWizardProgressLabel}>STEP {step + 1} OF 5</Text><Text style={styles.helperWizardProgressName}>{stepLabels[step]}</Text></View>
        <View style={styles.helperWizardTrack}><View style={[styles.helperWizardFill, { width: `${((step + 1) / 5) * 100}%` }]} /></View>
        <View style={styles.helperWizardStepLabels}>{stepLabels.map((label, index) => <View key={label} style={styles.helperWizardStepLabelItem}><View style={[styles.helperWizardDot, index <= step && styles.helperWizardDotActive]} /><Text style={[styles.helperWizardStepLabel, index === step && styles.helperWizardStepLabelActive]}>{label}</Text></View>)}</View>
      </View>

      {step === 0 ? <>
        <Text style={styles.formTitle}>First, your contact details.</Text>
        <Text style={styles.formSubtitle}>Use the name on your NIN. Our review team may contact you by phone or WhatsApp if they need to confirm anything.</Text>
        {applicationDetailsLocked ? <View style={styles.noticeBox}><Ionicons name="lock-closed-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>Your submitted contact details are with the review team and cannot be changed here.</Text></View> : null}
        <View style={styles.helperWizardSectionCard}>
          <Text style={styles.helperWizardSectionTitle}>Who are we contacting?</Text>
          <Text style={styles.inputLabel}>Full legal name</Text>
          <TextInput accessibilityLabel="Full legal name" value={fullName} editable={!applicationDetailsLocked} onChangeText={setFullName} autoCapitalize="words" style={styles.textInput} placeholder="Name as shown on your NIN" placeholderTextColor={C.subtle} />
          <Text style={styles.inputLabel}>Email address</Text>
          <TextInput accessibilityLabel="Email address" value={email} editable={!applicationDetailsLocked} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={styles.textInput} placeholder="you@example.com" placeholderTextColor={C.subtle} />
          <Text style={styles.inputLabel}>Phone number</Text>
          <TextInput accessibilityLabel="Phone number" value={phone} editable={!applicationDetailsLocked} onChangeText={setPhone} keyboardType="phone-pad" style={styles.textInput} placeholder="+234 801 234 5678" placeholderTextColor={C.subtle} />
          <Text style={styles.inputLabel}>WhatsApp number</Text>
          <TextInput accessibilityLabel="WhatsApp number" value={whatsappPhone} editable={!applicationDetailsLocked && !approved} onChangeText={setWhatsappPhone} keyboardType="phone-pad" style={styles.textInput} placeholder="+234 801 234 5678" placeholderTextColor={C.subtle} />
          <Pressable accessibilityRole="button" disabled={applicationDetailsLocked || approved} onPress={() => setWhatsappPhone(phone)} style={{ alignSelf: "flex-start", paddingVertical: 9 }}><Text style={styles.sectionAction}>My WhatsApp is the same as my phone</Text></Pressable>
        </View>
      </> : null}

      {step === 1 ? <>
        <Text style={styles.formTitle}>Verify your identity.</Text>
        <Text style={styles.formSubtitle}>Upload a clear image of the front of your NIN card or slip for a private manual identity review. You do not need to type your NIN.</Text>
        <View style={styles.helperWizardPrivacy}><Ionicons name="shield-checkmark" size={20} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.helperWizardPrivacyTitle}>Private identity review</Text><Text style={styles.helperWizardPrivacyText}>Your NIN-card image and optional supporting document are uploaded through a private verification service. They are not shown on your public helper profile.</Text></View></View>
        <View style={styles.helperWizardSectionCard}>
          <Text style={styles.helperWizardSectionTitle}>Your NIN card or slip</Text>
          <Text style={styles.smallMuted}>You do not need to type your NIN. Upload a clear image so an admin can check it privately before approving your application.</Text>
        </View>
        {uploadCard("NIN card / slip image", "Required. Take a clear photo of the front of your NIN card or slip. Make sure every detail is readable.", ninImageUri, "nin", true, hasUsableNinEvidence)}
        {uploadCard("Additional document", "Optional. Add another relevant document or the reverse of your NIN card if the team may need it.", additionalDocumentUri, "additional", false, hasUsableAdditionalEvidence)}
        <Text style={styles.formFootnote}>No profile selfie, face photo or animal photo is required.</Text>
      </> : null}

      {step === 2 ? <>
        <Text style={styles.formTitle}>What kind of help can you offer?</Text>
        <Text style={styles.formSubtitle}>Choose every service you can confidently deliver. Only select work you are able to complete safely and reliably.</Text>
        <View style={styles.helperWizardSectionCard}>
          {getLaunchServices().map((service) => {
            const selected = services.includes(service.id);
            return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: applicationDetailsLocked }} accessibilityLabel={service.name} key={service.id} disabled={applicationDetailsLocked} onPress={() => toggle(services, service.id, setServices)} style={[styles.helperChoice, selected && styles.helperChoiceActive]}>
              <ServiceIcon service={service} size={20} /><View style={{ flex: 1 }}><Text style={[styles.helperChoiceText, selected && styles.helperChoiceTextActive]}>{service.name}</Text><Text style={styles.smallMuted}>{selected ? "Added to your services" : "Tap to add this service"}</Text></View>
              <Ionicons name={selected ? "checkbox" : "square-outline"} size={20} color={selected ? C.primary : C.subtle} />
            </Pressable>;
          })}
        </View>
      </> : null}

      {step === 3 ? <>
        <Text style={styles.formTitle}>Where are you willing to work?</Text>
        <Text style={styles.formSubtitle}>Choose the neighbourhoods and towns where you can accept jobs. These are the places you are willing to work. This does not use your current GPS location.</Text>
        <View style={styles.helperWizardSectionCard}>
          <Text style={styles.helperWizardSectionTitle}>Add a working neighbourhood</Text>
          <TextInput accessibilityLabel="Working neighbourhood or town" value={areaSearch} editable={!applicationDetailsLocked} onChangeText={(value) => { setAreaSearch(value); setAreaSearchMessage(""); }} onSubmitEditing={addWorkArea} returnKeyType="done" autoCapitalize="words" autoCorrect={false} maxLength={80} style={styles.textInput} placeholder="e.g. Ekosodin, Benin City" placeholderTextColor={C.subtle} />
          <AppButton label="Add working area" icon="add-circle-outline" variant="secondary" disabled={applicationDetailsLocked || !areaSearch.trim() || areas.length >= 30} onPress={addWorkArea} />
          {areaSearchMessage ? <Text style={styles.smallMuted}>{areaSearchMessage}</Text> : null}
          <Text style={styles.inputLabel}>Suggested neighbourhoods</Text>
          <View style={styles.helperAreaGrid}>{SERVICE_AREAS.map((area) => {
            const selected = areas.some((item) => item.toLowerCase() === area.toLowerCase());
            return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: applicationDetailsLocked }} accessibilityLabel={area} key={area} disabled={applicationDetailsLocked} onPress={() => toggleWorkArea(area)} style={[styles.helperAreaChip, selected && styles.helperAreaChipActive]}><Text style={[styles.helperAreaText, selected && styles.helperAreaTextActive]}>{area}</Text>{selected ? <Ionicons name="checkmark-circle" size={15} color={C.primary} /> : null}</Pressable>;
          })}</View>
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 13 }} />
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 9 }}>
            <Text style={styles.helperWizardSectionTitle}>Your selected working areas</Text>
            <Text style={styles.smallMuted}>{areas.length}/30</Text>
          </View>
          {areas.length ? <View style={{ gap: 8 }}>{areas.map((area) => <View key={area.toLowerCase()} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}>
            <Ionicons name="business-outline" size={17} color={C.primary} />
            <Text style={[styles.cardTitle, { flex: 1 }]}>{area}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${area}`} disabled={applicationDetailsLocked} onPress={() => { setAreas((previous) => previous.filter((item) => item.toLowerCase() !== area.toLowerCase())); setAreaSearchMessage(area + " removed from your working areas."); }} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 3, paddingLeft: 8 }}><Ionicons name="close-circle-outline" size={17} color={C.danger} /><Text style={{ color: C.danger, fontSize: 11, fontWeight: "700" }}>Remove</Text></Pressable>
          </View>)}</View> : <Text style={styles.smallMuted}>No working areas selected yet. Add at least one neighbourhood or town.</Text>}
        </View>
        <View style={styles.helperApplicationAvailabilityCard}><View style={{ flex: 1 }}><Text style={styles.helperApplicationValueTitle}>Available for work</Text><Text style={styles.helperApplicationValueDetail}>This is your preference. You can turn availability on or off later.</Text></View><Switch accessibilityLabel="Available for work" value={available} disabled={applicationDetailsLocked} onValueChange={setAvailable} trackColor={{ false: C.line, true: C.primarySoft }} thumbColor={available ? C.primary : "#FFFFFF"} /></View>
      </> : null}

      {step === 4 ? <>
        <Text style={styles.formTitle}>Review before you send.</Text>
        <Text style={styles.formSubtitle}>Check your details. Your application will go to our authorised team for a manual review.</Text>
        <View style={styles.helperWizardReviewCard}>
          <Text style={styles.helperWizardReviewHeading}>CONTACT</Text>
          <Text style={styles.cardTitle}>{fullName || "Full legal name"}</Text><Text style={styles.smallMuted}>{email}</Text><Text style={styles.smallMuted}>{normalizePhone(phone)} · WhatsApp {normalizePhone(whatsappPhone)}</Text>
          <View style={styles.helperWizardReviewDivider} />
          <Text style={styles.helperWizardReviewHeading}>IDENTITY DOCUMENTS</Text>
          <View style={styles.helperWizardReviewRow}><Ionicons name="card-outline" size={18} color={C.primary} /><Text style={styles.smallMuted}>NIN image: {ninImageUri || hasUsableNinEvidence ? "ready / already on file" : "not added"}</Text></View>
          <View style={styles.helperWizardReviewRow}><Ionicons name="document-attach-outline" size={18} color={C.primary} /><Text style={styles.smallMuted}>Additional document: {additionalDocumentUri || hasUsableAdditionalEvidence ? "attached" : "not added (optional)"}</Text></View>
          <View style={styles.helperWizardReviewDivider} />
          <Text style={styles.helperWizardReviewHeading}>SERVICES</Text><Text style={styles.smallMuted}>{services.map((id) => SERVICES.find((service) => service.id === id)?.shortName ?? id).join(" · ") || "No services selected"}</Text>
          <View style={styles.helperWizardReviewDivider} />
          <Text style={styles.helperWizardReviewHeading}>WORKING NEIGHBOURHOODS</Text><Text style={styles.smallMuted}>{areas.join(" · ") || "No working areas selected"}</Text>
        </View>
        <View style={styles.helperWizardPrivacy}><Ionicons name="time-outline" size={20} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.helperWizardPrivacyTitle}>What happens after submission?</Text><Text style={styles.helperWizardPrivacyText}>Your application will show as pending review. An admin will open your NIN image and any optional supporting image, then approve or reject your application. Your helper profile remains hidden until approval.</Text></View></View>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent(!consent)} style={styles.helperApplicationConsentRow}><Ionicons name={consent ? "checkbox" : "square-outline"} size={22} color={consent ? C.primary : C.subtle} /><Text style={styles.helperApplicationConsentText}>I agree that Neighbourhood Help may securely store and manually review my NIN and uploaded document, and contact me by phone or WhatsApp. I understand that submitting an application does not mean I am approved.</Text></Pressable>
      </> : null}

      {formError ? <View style={styles.helperWizardError}><Ionicons name="alert-circle-outline" size={18} color={C.danger} /><Text style={styles.helperWizardErrorText}>{formError}</Text></View> : null}
      <View style={styles.helperWizardFooter}>
        {step > 0 ? <AppButton label="Back" icon="arrow-back-outline" variant="secondary" disabled={submitting} onPress={() => { setFormError(""); setStep((value) => Math.max(0, value - 1)); }} /> : <AppButton label="Exit setup" icon="close-outline" variant="secondary" onPress={onBack} />}
        <AppButton label={submitting ? "Sending for review…" : step === 4 ? "Submit application" : "Continue"} icon={step === 4 ? "send-outline" : "arrow-forward"} loading={submitting} disabled={submitting || approved} onPress={continueStep} />
      </View>
      <Text style={styles.formFootnote}>Your information is handled privately. An admin reviews your uploaded images and makes the final approval decision.</Text>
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



function HelperProfileEditScreen({ helper, onBack, onSave, isLiveApproved = false }: {
  helper: Helper;
  onBack: () => void;
  isLiveApproved?: boolean;
  onSave: (profile: Pick<Helper, "name" | "initials" | "specialty" | "services" | "areas">) => void | Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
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
      <Text style={styles.formSubtitle}>{isLiveApproved ? "Keep your approved helper details, services and work areas up to date. Changes are saved to your account." : "Customers see an accurate description when you're assigned. Changes here are stored only in this device preview."}</Text>
      <Text style={styles.inputLabel}>Full name</Text>
      <TextInput accessibilityLabel="Helper full name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="Your full name" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Text style={styles.inputLabel}>What best describes your work?</Text>
      <TextInput accessibilityLabel="Work description" value={specialty} onChangeText={setSpecialty} placeholder="e.g. Home and errands helper" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Text style={styles.inputLabel}>Services you provide</Text>
      <View style={styles.helperChoiceList}>{getLaunchServices().map((service) => {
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
      <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>{isLiveApproved ? "Saved services and work areas will be used when new jobs are matched to you. Your existing admin approval and verification status will remain unchanged." : "Changes to this sample profile are saved only in this device preview."}</Text></View>
      <AppButton label={saving ? "Saving profile…" : "Save work profile"} icon="checkmark" loading={saving} onPress={() => {
        if (!name.trim() || !specialty.trim()) { Alert.alert("Complete your profile", "Add your name and a short work description."); return; }
        if (!services.length || !areas.length) { Alert.alert("Choose your coverage", "Select at least one service and one neighbourhood."); return; }
        const initials = name.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase();
        void (async () => {
          setSaving(true);
          try { await onSave({ name: name.trim(), initials, specialty: specialty.trim(), services, areas }); }
          catch (error) { Alert.alert("Profile not saved", backendErrorMessage(error, "Check your connection and try again.")); }
          finally { setSaving(false); }
        })();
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
      <View style={styles.safetyWarning}><Ionicons name="alert-circle-outline" size={19} color={C.amber} /><Text style={styles.safetyWarningText}>Helper earnings are credited after Paystack confirms a customer payment. Withdrawals require a verified bank account and active transfer access. SMS and email also require production configuration. For immediate danger, contact local emergency services first.</Text></View>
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

function ComposeScreen(props: { initialServiceId: string | null; addresses: string[]; addressRecords?: Pick<RemoteCustomerAddress, "address_line" | "area">[]; area: string; liveAccount?: boolean; onBack: () => void; onCreate: (input: { serviceId: string; description: string; area: string; address: string; preferredWindow: string; scheduledAt?: string; budgetMinor?: number; location: GeoPoint }) => void | Promise<void> }) {
  const serviceId = props.initialServiceId ?? "laundry";
  const selectedService = serviceFor(serviceId);
  const quoteFirst = QUOTE_FIRST_SERVICE_IDS.has(serviceId);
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
  const [quantity, setQuantity] = useState(1);
  const [emptyCylinderSwap, setEmptyCylinderSwap] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [location, setLocation] = useState<GeoPoint | undefined>();
  const [locationArea, setLocationArea] = useState(props.area || "");
  const [locating, setLocating] = useState(false);
  const [locationPermissionDenied, setLocationPermissionDenied] = useState(false);
  const selectedAddressRecord = props.addressRecords?.find((item) => item.address_line.trim().toLowerCase() === address.trim().toLowerCase());
  const requestArea = selectedAddressRecord?.area || locationArea || props.area || "Current location";
  const updateServiceAddress = (value: string) => {
    setAddress(value);
    const matchingSavedAddress = props.addressRecords?.find((item) => item.address_line.trim().toLowerCase() === value.trim().toLowerCase());
    setLocationArea(matchingSavedAddress?.area || props.area || "");
  };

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
  const todayAtFive = () => { const value = new Date(); value.setHours(17, 0, 0, 0); if (value.getTime() <= Date.now()) value.setDate(value.getDate() + 1); return value; };
  const preferredWindow = scheduleMode === "asap" ? "As soon as available"
    : scheduleMode === "today-5pm" ? (scheduledDate.toDateString() === new Date().toDateString() ? "Today · 5 PM" : "Tomorrow · 5 PM")
      : scheduledDate.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
  const selectedDetailText = [
    selectedOptions.join(", "),
    `Quantity: ${quantity}`,
    serviceId === "gas" && emptyCylinderSwap ? "Empty cylinder swap requested" : "",
    description.trim(),
  ].filter(Boolean).join(". ");
  const finalDescription = [
    selectedDetailText || selectedService.description,
    gateNote.trim() ? `Access details: ${gateNote.trim()}` : "",
    `Pickup window: ${pickupWindow}`,
  ].filter(Boolean).join(". ");
  const showQuantity = ["gas", "water", "market", "parcel", "waste", "laundry"].includes(serviceId);
  const scheduledAt = scheduleMode === "asap" ? undefined : (scheduleMode === "today-5pm" ? todayAtFive().toISOString() : scheduledDate.toISOString());
  const parsedBudget = Number(budgetInput.replace(/[\s,]/g, "").trim());
  const budgetMinor = Number.isFinite(parsedBudget) && parsedBudget > 0 ? Math.round(parsedBudget * 100) : 0;

  const submitRequest = async () => {
    if (submitLock.current) return;
    if (!quoteFirst && budgetMinor < 10000) {
      Alert.alert("Enter your opening offer", "Set an opening offer of at least ₦100. A helper can accept it or suggest another amount.");
      return;
    }
    if (!location) {
      Alert.alert("GPS location required", "Tap Use my current location and allow location access before sending your request.");
      return;
    }
    if (!address.trim() || address.trim().length < 6) {
      Alert.alert("Add your service address", "Include your house, flat, building or a nearby landmark.");
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    try {
      await props.onCreate({ serviceId, description: finalDescription, area: requestArea, address: address.trim(), preferredWindow, scheduledAt, budgetMinor: quoteFirst ? undefined : budgetMinor, location });
    } catch (error) {
      submitLock.current = false;
      setSubmitting(false);
      const message = backendErrorMessage(error, "Your request could not be sent. Check your internet connection and try again.");
      const networkIssue = /network|connect|fetch failed|timeout|internet|socket/i.test(message);
      Alert.alert(networkIssue ? "Connection problem" : "Request not saved", networkIssue ? "We couldn't reach Neighbourhood Help. Check your internet connection, then try again." : message, [
        { text: "Cancel", style: "cancel" },
        { text: "Try again", onPress: () => { void submitRequest(); } },
      ]);
    }
  };

  const useLocation = async () => {
    if (locating) return;
    setLocating(true);
    setLocationPermissionDenied(false);
    try {
      const position = await requestDeviceGpsPosition();
      const point: GeoPoint = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy ?? undefined, updatedAt: new Date().toISOString() };
      setLocation(point);
      try {
        const results = await Location.reverseGeocodeAsync({ latitude: point.latitude, longitude: point.longitude });
        const first = results[0];
        if (first) {
          const neighbourhood = first.district || first.subregion || first.name || first.city || first.region || "Current location";
          const city = first.city || first.region || "";
          const area = city && city.toLowerCase() !== neighbourhood.toLowerCase() ? neighbourhood + ", " + city : neighbourhood;
          setLocationArea(area);
          // GPS is used for nearby-helper matching only; keep the customer's service address unchanged.
        } else {
          setLocationArea(props.area || "Current location");
        }
      } catch {
        setLocationArea(props.area || "Current location");
        if (!address.trim()) setAddress(props.area || "Current location");
      }
    } catch (error) {
      setLocation(undefined);
      setLocationPermissionDenied(true);
      Alert.alert("Turn on your location", backendErrorMessage(error, "Enable GPS and allow location access, then try again."), [
        { text: "Not now", style: "cancel" },
        { text: "Try again", onPress: () => { void useLocation(); } },
        { text: "Open settings", onPress: () => { void Linking.openSettings().catch(() => undefined); } },
      ]);
    } finally { setLocating(false); }
  };

  useEffect(() => {
    if (step === 2 && !location && !locating) void useLocation();
  }, [step]);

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
        <Pressable accessibilityRole="button" onPress={() => updateServiceAddress(props.addresses[0])} style={styles.savedAddressChange}><Text style={styles.savedAddressChangeText}>Use</Text></Pressable>
      </View> : <View style={styles.noticeBox}><Ionicons name="information-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>No saved address yet. Enter the service address below.</Text></View>}
      {props.addresses.length > 1 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedAddressChips}>{props.addresses.map((saved) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: address === saved }} key={saved} onPress={() => updateServiceAddress(saved)} style={[styles.savedAddressChip, address === saved && styles.savedAddressChipActive]}><Ionicons name="bookmark-outline" size={13} color={address === saved ? C.primary : C.secondary} /><Text numberOfLines={1} style={[styles.savedAddressText, address === saved && styles.savedAddressTextActive]}>{saved}</Text></Pressable>)}</ScrollView> : null}
      <Text style={styles.inputLabel}>Service address</Text>
      <TextInput accessibilityLabel="Service address" value={address} onChangeText={updateServiceAddress} placeholder="House / flat number, street or landmark" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: locating }} disabled={locating} onPress={() => { void useLocation(); }} style={styles.locationAction}><Ionicons name="locate-outline" size={18} color={C.primary} /><Text style={styles.locationActionText}>{locating ? "Finding your location…" : "Use my current location"}</Text></Pressable>
      {location ? <View style={styles.noticeBox}><Ionicons name="checkmark-circle" size={18} color={C.primary} /><Text style={styles.noticeText}>GPS confirmed. Your saved address remains the service destination; your coordinates help us find nearby helpers.</Text></View> : <View style={styles.backendDependencyNote}><Ionicons name="information-circle-outline" size={18} color={C.amber} /><Text style={styles.backendDependencyText}>{locationPermissionDenied ? "Location permission is required to continue. Enable location access for Neighbourhood Help in your phone settings, then retry location." : "GPS is required to find nearby helpers. Allow location access when your phone asks."}</Text></View>}
      <Text style={styles.inputLabel}>Gate or flat details <Text style={styles.smallMuted}>(optional)</Text></Text>
      <TextInput accessibilityLabel="Gate or flat details (optional)" value={gateNote} onChangeText={setGateNote} placeholder="e.g. Blue gate, ring the bell twice" placeholderTextColor={C.subtle} style={styles.textInput} />
      <Text style={styles.formFootnote}>Your assigned helper will see these instructions after the job is agreed.</Text>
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
      <AppButton label={locating ? "Finding your location…" : "Continue"} icon="arrow-forward" disabled={!address.trim() || address.trim().length < 6 || locating || !location} onPress={() => setStep(3)} />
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
        <Text style={styles.formFootnote}>Your helper will review the details and suggest a price. You can discuss and agree it before any work begins.</Text>
      </View>}
      <View style={styles.detailCard}>
        <Text style={styles.sectionTitle}>Summary</Text>
        <DetailRow label="Service" value={`${selectedService.shortName} · ${selectedOptions[0] ?? "Service details"}`} />
        <DetailRow label="Details" value={finalDescription} />
        <DetailRow label="Address" value={address} />
        <DetailRow label="When" value={preferredWindow} />
        {!quoteFirst ? <DetailRow label="Your opening offer" value={budgetMinor ? formatNaira(budgetMinor) : "Not set"} /> : null}
      </View>
      {!location ? <View style={styles.backendDependencyNote}><Ionicons name="information-circle-outline" size={18} color={C.amber} /><Text style={styles.backendDependencyText}>GPS is required before you can send this request. Go back and tap “Use my current location”.</Text></View> : null}
      <View style={styles.priceTrustNote}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><View style={{ flex: 1 }}><Text style={styles.sectionTitle}>No payment is due now</Text><Text style={styles.noticeText}>You agree the final price with the helper. Paystack payment is requested only after the service is completed and you confirm it.</Text></View></View>
      {quoteFirst ? <AppButton label={submitting ? "Sending request…" : "Request a quote"} icon="arrow-forward" loading={submitting} disabled={submitting || !address.trim() || !location} onPress={() => { void submitRequest(); }} /> : <AppButton label={submitting ? "Sending request…" : "Send request"} icon="arrow-forward" loading={submitting} disabled={submitting || !address.trim() || !location || budgetMinor < 10000} onPress={() => { void submitRequest(); }} />}
      <Text style={styles.formFootnote}>{props.liveAccount ? "Your request will be sent to nearby approved helpers after submission." : "Local preview only. No helper will receive this request on another device."}</Text>
    </ScrollView>
  </KeyboardAvoidingView>;

  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="New request" onBack={props.onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      {stepTrack(1)}
      <Text style={styles.requestStepEyebrow}>STEP 1 OF 3 · DETAILS</Text>
      <View style={styles.selectedServiceSummary}><ServiceIcon service={selectedService} size={22} /><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{selectedService.name}</Text><Text style={styles.rowSub}>{selectedService.description}</Text></View><Text style={styles.reviewPriceLabel}>{quoteFirst ? "Quote first" : "Offer price"}</Text></View>
      <Text style={styles.formTitle}>{serviceId === "gas" ? "Tell us about your gas delivery" : serviceId === "laundry" ? "What do you need washed?" : serviceId === "cleaning" ? "Tell us about your space" : `What do you need for ${selectedService.shortName.toLowerCase()}?`}</Text>
      <Text style={styles.formSubtitle}>Choose the options that fit. You can add more detail below.</Text>
      <Text style={styles.inputLabel}>{serviceId === "gas" ? "Cylinder size" : serviceId === "laundry" ? "Service type" : serviceId === "cleaning" ? "Place or clean type" : "Choose the options that fit"}</Text>
      <View style={styles.quickOptionWrap}>{quickOptions.map((option) => <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selectedOptions.includes(option) }} key={option} onPress={() => toggleQuickOption(option)} style={[styles.quickOptionChip, selectedOptions.includes(option) && styles.quickOptionChipSelected]}><Text style={[styles.quickOptionText, selectedOptions.includes(option) && styles.quickOptionTextSelected]}>{option}</Text></Pressable>)}</View>
      {serviceId === "gas" ? <Pressable accessibilityRole="switch" accessibilityState={{ checked: emptyCylinderSwap }} onPress={() => setEmptyCylinderSwap((value) => !value)} style={styles.swapOptionRow}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>I have an empty cylinder to swap</Text><Text style={styles.rowSub}>The helper takes the empty one back.</Text></View><View style={[styles.toggleTrack, emptyCylinderSwap && styles.toggleTrackActive]}><View style={[styles.toggleThumb, emptyCylinderSwap && styles.toggleThumbActive]} /></View></Pressable> : null}
      {showQuantity ? <View style={styles.quantityRow}><View style={{ flex: 1 }}><Text style={styles.inputLabel}>Quantity</Text><Text style={styles.rowSub}>How many {serviceId === "gas" ? "cylinders" : serviceId === "water" ? "dispensers" : "items"}?</Text></View><View style={styles.quantityStepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease quantity" disabled={quantity <= 1} onPress={() => setQuantity((value) => Math.max(1, value - 1))} style={[styles.quantityButton, quantity <= 1 && { opacity: 0.45 }]}><Ionicons name="remove" size={17} color={C.primary} /></Pressable><Text style={styles.quantityValue}>{quantity}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase quantity" onPress={() => setQuantity((value) => value + 1)} style={styles.quantityButton}><Ionicons name="add" size={17} color={C.primary} /></Pressable></View></View> : null}
      <Text style={styles.inputLabel}>Anything else the helper should know? <Text style={styles.smallMuted}>(optional)</Text></Text>
      <TextInput accessibilityLabel="Describe the service you need" value={description} onChangeText={setDescription} placeholder="Add special instructions or preferences…" placeholderTextColor={C.subtle} multiline style={[styles.textInput, styles.multilineInput]} textAlignVertical="top" />
      <AppButton label="Continue" icon="arrow-forward" onPress={() => setStep(2)} />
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
  const [serviceId, setServiceId] = useState(props.routine?.serviceId ?? "laundry");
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
    setServiceId(routine?.serviceId ?? "laundry");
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
          {getLaunchServices().map((service) => (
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
            catch (error) { Alert.alert("Routine not saved", backendErrorMessage(error, "Please check your connection and try again.")); }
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
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 13, marginTop: 12, padding: 13, borderRadius: 16, backgroundColor: C.primarySoft }}>
    <View style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={{ position: "absolute", width: 34, height: 34, borderRadius: 17, backgroundColor: C.primary, opacity, transform: [{ scale }] }} />
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" }}><Ionicons name="location" size={18} color="#FFFFFF" /></View>
    </View>
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={styles.cardTitle}>Finding a nearby helper</Text>
      <Text style={styles.cardSub}>Checking approved helpers near {area || "your current location"}.</Text>
    </View>
    <ActivityIndicator color={C.primary} />
  </View>;
}

function ProgressSteps({ status }: { status: RequestStatus }) {
  const steps = ["Received", "Helper assigned", "On the way", "In progress", "Ready to confirm", "Completed"];
  const current = status === "matching" ? 0 : status === "assigned" ? 1 : status === "on_the_way" ? 2 : status === "in_progress" ? 3 : status === "awaiting_confirmation" ? 4 : status === "completed" ? 5 : -1;
  return <View style={styles.progressSteps}>{steps.map((step, index) => <View key={step} style={styles.progressStep}><View style={[styles.progressStepDot, index <= current && styles.progressStepDone]}>{index < current ? <Ionicons name="checkmark" size={11} color="#FFFFFF" /> : null}</View>{index < steps.length - 1 ? <View style={[styles.progressStepLine, index < current && styles.progressStepLineDone]} /> : null}<Text style={[styles.progressStepText, index <= current && styles.progressStepTextDone]}>{step}</Text></View>)}</View>;
}
function DetailRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>;
}

function RequestChatsList(props: {
  chats: RemoteRequestChat[]; loading: boolean; onRefresh: () => void; onOpen: (requestOfferId: string) => void;
}) {
  return <View style={{ gap: 10 }}>
    {props.loading && !props.chats.length ? <View style={[styles.loadingStage, { paddingVertical: 26 }]}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading your conversations…</Text></View>
      : props.chats.length ? props.chats.map((chat) => {
        const initials = (chat.counterpart_name || "NH").split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
        const unreadCount = Number((chat as RemoteRequestChat & { unread_count?: number }).unread_count ?? 0);
        return <Pressable key={chat.chat_id} accessibilityRole="button" onPress={() => props.onOpen(chat.request_offer_id)}
          style={({ pressed }) => [styles.supportCaseCard, { padding: 14, borderRadius: 17, alignItems: "center", backgroundColor: C.surface, borderColor: C.line }, pressed && styles.pressed]}>
          <View style={{ position: "relative" }}>
            <Avatar initials={initials} />
            {unreadCount > 0 ? <View style={{ position: "absolute", top: -3, right: -3, minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 4, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: C.surface }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "800" }}>{unreadCount > 9 ? "9+" : unreadCount}</Text></View> : null}
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={[styles.cardTitle, { flex: 1 }]} numberOfLines={1}>{chat.counterpart_name}</Text>
              <Text style={styles.smallMuted}>{formatTime(chat.last_message_at)}</Text>
            </View>
            <Text style={[styles.cardSub, { color: C.primary, fontWeight: "700" }]} numberOfLines={1}>{chat.task_title}</Text>
            <Text style={styles.cardSub} numberOfLines={2}>{chat.last_message_type === "price_offer" ? "Price offer · " : ""}{chat.last_message}</Text>
            {chat.agreed_price_minor != null ? <Text style={{ color: C.primary, fontSize: 12, fontWeight: "700" }}>Agreed price · {formatNaira(chat.agreed_price_minor)}</Text> : <Text style={styles.smallMuted}>Private request conversation</Text>}
          </View>
          <View style={{ width: 28, height: 28, borderRadius: 10, backgroundColor: C.surfaceMuted, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-forward" size={16} color={C.primary} /></View>
        </Pressable>;
      })
      : <View style={[styles.messageEmptyCard, { borderRadius: 18, paddingVertical: 24 }]}>
        <View style={styles.messageEmptyIcon}><Ionicons name="chatbubbles-outline" size={24} color={C.primary} /></View>
        <Text style={styles.cardTitle}>No helper chats yet</Text>
        <Text style={[styles.cardSub, { textAlign: "center" }]}>When you open a chat from a helper’s offer, the conversation and price discussion will appear here.</Text>
      </View>}
  </View>;
}

function RequestChatScreen(props: {
  chat: RemoteRequestChat | null; messages: RemoteRequestChatMessage[]; loading: boolean; sending: boolean; currentUserId: string | null;
  onBack: () => void; onRefresh: () => void; onSend: (message: string) => Promise<void>;
  onRealtimeMessage: (message: RemoteRequestChatMessage) => void;
  onAcceptPrice: () => Promise<void>; onCounterPrice: (amountMinor: number) => Promise<void>;
  allowInitialHelperQuote?: boolean;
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
    catch { /* Keep the draft when the parent reports a failed send. */ }
  };
  const accept = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try { await props.onAcceptPrice(); }
    catch (error) { Alert.alert("Price not accepted", backendErrorMessage(error, "Refresh the conversation and try again.")); }
    finally { setActionBusy(false); }
  };
  const counter = async () => {
    const amount = Number(counterInput.replace(/[\s,]/g, ""));
    const minor = Math.round(amount * 100);
    if (!Number.isFinite(minor) || minor < 10000) { Alert.alert("Check your price", "Enter an amount of at least ₦100."); return; }
    if (actionBusy) return;
    setActionBusy(true);
    try { await props.onCounterPrice(minor); setCounterInput(""); }
    catch (error) { Alert.alert("Price not sent", backendErrorMessage(error, "Refresh the conversation and try again.")); }
    finally { setActionBusy(false); }
  };
  const counterpartInitials = (props.chat?.counterpart_name || "NH").split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <BackHeader title="Conversation" onBack={props.onBack} />
    {props.chat ? <View style={{ paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.surface, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}>
        <Avatar initials={counterpartInitials} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.rowTitle}>{props.chat.counterpart_name}</Text>
          <Text style={styles.rowSub}>{props.chat.counterpart_role === "helper" ? "Neighbourhood Help helper" : "Customer"} · Private chat</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh conversation" onPress={props.onRefresh} style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.surfaceMuted, alignItems: "center", justifyContent: "center" }}><Ionicons name="refresh-outline" size={18} color={C.primary} /></Pressable>
      </View>
      <View style={{ backgroundColor: C.surfaceMuted, borderRadius: 12, padding: 11, flexDirection: "row", alignItems: "center", gap: 9 }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}><Ionicons name="briefcase-outline" size={16} color={C.primary} /></View>
        <View style={{ flex: 1, gap: 2 }}><Text style={{ color: C.secondary, fontSize: 10, fontWeight: "700" }}>THIS CONVERSATION IS ABOUT</Text><Text style={{ color: C.ink, fontSize: 12, fontWeight: "700" }}>{props.chat.task_title}</Text></View>
        {props.chat.agreed_price_minor != null ? <View style={{ alignItems: "flex-end" }}><Text style={{ color: C.secondary, fontSize: 9, fontWeight: "700" }}>AGREED</Text><Text style={{ color: C.primary, fontSize: 12, fontWeight: "800" }}>{formatNaira(props.chat.agreed_price_minor)}</Text></View> : null}
      </View>
      <Text style={styles.formFootnote}>Keep your discussion here. Your private address and phone number are not shown in this chat.</Text>
    </View> : null}
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 15, paddingTop: 16, paddingBottom: 20, gap: 11, flexGrow: 1, backgroundColor: C.background }}>
      {props.loading ? <View style={styles.loadingStage}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Opening your private conversation…</Text></View> : !props.chat ? <EmptyState icon="chatbubble-ellipses-outline" title="Chat unavailable" detail="Go back to Messages and open a request conversation again." /> : null}
      {props.allowInitialHelperQuote && props.chat?.can_send ? <View style={{ backgroundColor: C.primarySoft, borderRadius: 18, padding: 14, gap: 9 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Ionicons name="pricetag-outline" size={18} color={C.primary} /><Text style={styles.sectionTitle}>Send your first quote</Text></View>
        <Text style={styles.cardSub}>No price has been proposed yet. Review the request details and send the amount you would charge. The customer must agree before the job can be assigned.</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: C.surface, borderRadius: 13, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line }}>
            <Text style={{ color: C.secondary, fontSize: 17, fontWeight: "700" }}>₦</Text>
            <TextInput accessibilityLabel="Your first quote in naira" value={counterInput} onChangeText={(value) => setCounterInput(value.replace(/[^0-9.,]/g, ""))} keyboardType="decimal-pad" placeholder="Enter your price" placeholderTextColor={C.subtle} style={[styles.textInput, { flex: 1, borderWidth: 0, backgroundColor: "transparent", paddingHorizontal: 8 }]} />
          </View>
          <AppButton label="Send quote" icon="send" compact loading={actionBusy} disabled={actionBusy || !counterInput.trim()} onPress={() => { void counter(); }} />
        </View>
      </View> : null}
      {props.chat && props.messages.length === 0 ? <View style={{ alignItems: "center", paddingVertical: 35, paddingHorizontal: 20, gap: 8 }}>
        <View style={{ width: 58, height: 58, borderRadius: 20, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}><Ionicons name="chatbubbles-outline" size={27} color={C.primary} /></View>
        <Text style={styles.cardTitle}>Start the conversation</Text>
        <Text style={[styles.cardSub, { textAlign: "center" }]}>Ask questions, clarify the job and agree on a price before anyone begins the work.</Text>
      </View> : null}
      {props.messages.map((message, index) => {
        const own = message.sender_id != null && message.sender_id === props.currentUserId;
        const meta = message.metadata ?? {};
        const senderRole = String(meta.sender_role ?? "");
        const proposalStatus = String(meta.status ?? "");
        const amountMinor = Number(meta.amount_minor ?? 0);
        const actionable = message.message_type === "price_offer" && proposalStatus === "pending" && senderRole !== props.chat?.actor_role && props.chat?.can_send && amountMinor >= 10000;
        const previousMessage = props.messages[index - 1];
        const currentDay = new Date(message.created_at).toLocaleDateString();
        const previousDay = previousMessage ? new Date(previousMessage.created_at).toLocaleDateString() : "";
        const dayLabel = !previousMessage || currentDay !== previousDay;
        if (message.message_type === "system") return <View key={message.id} style={{ alignItems: "center", gap: 7 }}>
          {dayLabel ? <Text style={{ color: C.subtle, fontSize: 10, fontWeight: "700" }}>{currentDay}</Text> : null}
          <View style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, backgroundColor: C.primarySoft, maxWidth: "92%" }}><Text style={{ color: C.primary, fontSize: 12, textAlign: "center", fontWeight: "600" }}>{message.body}{amountMinor > 0 ? " · " + formatNaira(amountMinor) : ""}</Text></View>
        </View>;
        if (message.message_type === "price_offer") return <View key={message.id} style={{ width: "100%", alignItems: own ? "flex-end" : "flex-start", gap: 7 }}>
          {dayLabel ? <Text style={{ color: C.subtle, fontSize: 10, fontWeight: "700", alignSelf: "center" }}>{currentDay}</Text> : null}
          <View style={{ width: "88%", borderRadius: 17, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, padding: 14, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: C.secondary, fontSize: 10, fontWeight: "800" }}>{meta.origin === "customer_budget" ? (own ? "YOUR OPENING BUDGET" : "CUSTOMER'S OPENING BUDGET") : (own ? "YOUR PRICE OFFER" : (senderRole === "helper" ? "HELPER'S PRICE OFFER" : "CUSTOMER'S COUNTEROFFER"))}</Text>
              <Ionicons name="pricetag-outline" size={15} color={C.primary} />
            </View>
            <Text style={{ fontSize: 24, fontWeight: "800", color: C.primary }}>{formatNaira(amountMinor)}</Text>
            <Text style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}>{message.body} · {formatTime(message.created_at)}</Text>
            {actionable ? <>
              <AppButton label="Accept this price" icon="checkmark-circle-outline" loading={actionBusy} disabled={actionBusy} onPress={() => { void accept(); }} />
              <Text style={styles.inputLabel}>Or make a counteroffer (₦)</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <TextInput accessibilityLabel="Counteroffer amount in naira" value={counterInput} onChangeText={(value) => setCounterInput(value.replace(/[^0-9.,]/g, ""))} keyboardType="decimal-pad" placeholder="Enter amount" placeholderTextColor={C.subtle} style={[styles.textInput, { flex: 1 }]} />
                <AppButton label="Send" icon="send" compact loading={actionBusy} disabled={actionBusy || !counterInput} onPress={() => { void counter(); }} />
              </View>
            </> : <Text style={{ color: C.secondary, fontSize: 12, fontWeight: "600" }}>{proposalStatus === "accepted" ? "Price accepted" : proposalStatus === "countered" ? "A newer offer has been sent" : proposalStatus === "rejected" ? "Offer declined" : proposalStatus === "pending" ? "Waiting for the other person" : "Price offer"}</Text>}
          </View>
        </View>;
        return <View key={message.id} style={{ width: "100%", alignItems: own ? "flex-end" : "flex-start", gap: 7 }}>
          {dayLabel ? <Text style={{ color: C.subtle, fontSize: 10, fontWeight: "700", alignSelf: "center" }}>{currentDay}</Text> : null}
          <View style={{ maxWidth: "84%", backgroundColor: own ? C.primary : C.surface, borderColor: own ? C.primary : C.line, borderWidth: own ? 0 : 1, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 17, borderBottomRightRadius: own ? 5 : 17, borderBottomLeftRadius: own ? 17 : 5 }}>
            <Text style={{ color: own ? "#FFFFFF" : C.ink, fontSize: 14, lineHeight: 20 }}>{message.body}</Text>
            <Text style={{ color: own ? "#DDEDE5" : C.secondary, fontSize: 10, marginTop: 5, textAlign: "right" }}>{formatTime(message.created_at)}</Text>
          </View>
        </View>;
      })}
    </ScrollView>
    {props.chat?.can_send ? <View style={{ paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.surface }}>
      <View style={[styles.composerRow, { paddingHorizontal: 0, paddingVertical: 0, borderTopWidth: 0, backgroundColor: "transparent" }]}>
        <TextInput accessibilityLabel="Write a chat message" value={draft} onChangeText={setDraft} placeholder="Write a message…" placeholderTextColor={C.subtle} style={[styles.composerInput, { maxHeight: 110, borderRadius: 18, backgroundColor: C.surfaceMuted }]} multiline />
        <Pressable accessibilityRole="button" accessibilityLabel="Send chat message" accessibilityState={{ disabled: !draft.trim() || props.sending, busy: props.sending }} disabled={!draft.trim() || props.sending} onPress={() => { void send(); }}
          style={[styles.sendButton, { width: 48, height: 48, borderRadius: 16 }, (!draft.trim() || props.sending) && styles.buttonDisabled]}>
          {props.sending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="arrow-up" size={20} color="#FFFFFF" />}
        </Pressable>
      </View>
    </View> : <View style={{ padding: 13, backgroundColor: C.surfaceMuted, alignItems: "center" }}><Text style={styles.cardSub}>This request has ended. You can still read your chat history.</Text></View>}
  </KeyboardAvoidingView>;
}

// TODO(backend): Add a per-helper offer decline action; do not cancel the entire customer request as a substitute.
function CustomerPriceNegotiationPanel(props: {
  negotiation?: RemotePriceNegotiation | null;
  loading?: boolean;
  onRefresh: () => void;
  onOpenChat: (requestOfferId: string) => void;
}) {
  const negotiation = props.negotiation;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <View style={styles.detailCard}>
    <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Agree on the price</Text><Pressable accessibilityRole="button" accessibilityLabel="Refresh price offers" onPress={props.onRefresh} style={styles.iconButton}><Ionicons name="refresh-outline" size={18} color={C.primary} /></Pressable></View>
    {negotiation?.customer_budget_minor ? <View style={styles.priceOfferCard}><Text style={styles.smallMuted}>YOUR OPENING OFFER</Text><Text style={styles.priceOfferAmount}>{formatNaira(negotiation.customer_budget_minor)}</Text></View> : null}
    {props.loading || !negotiation ? <View style={styles.negotiationLoading}><ActivityIndicator color={C.primary} /><Text style={styles.cardSub}>Loading helper price offers…</Text></View> : negotiation.offers.length === 0 ? <Text style={styles.cardSub}>We're finding approved nearby helpers. They'll review your request and send a price for you to discuss before work begins.</Text> : negotiation.offers.map((offer) => {
      const proposal = offer.current_proposal;
      const helperHasCountered = proposal?.sender_role === "helper" && proposal.status === "pending";
      const customerWaiting = proposal?.sender_role === "customer" && proposal.status === "pending";
      const expiresAt = Date.parse(offer.expires_at);
      const hasExpiry = Number.isFinite(expiresAt);
      const remainingMs = hasExpiry ? Math.max(0, expiresAt - now) : 0;
      const remainingMinutes = Math.floor(remainingMs / 60000);
      const remainingSeconds = Math.floor((remainingMs % 60000) / 1000);
      const expiryLabel = !hasExpiry ? "Expiry not available" : remainingMs <= 0 ? "Offer expired" : `Offer expires in ${String(remainingMinutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
      const difference = proposal && negotiation.customer_budget_minor != null ? proposal.amount_minor - negotiation.customer_budget_minor : null;
      return <View key={offer.request_offer_id} style={styles.counterOfferCard}>
        <View style={styles.counterOfferHeader}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{offer.helper_name || "Verified nearby helper"}</Text><Text style={styles.smallMuted}>{proposal ? proposal.sender_role === "helper" ? "Helper's suggestion" : "Your latest counteroffer" : "Waiting for a response"}</Text></View><View style={[styles.counterExpiry, remainingMs <= 0 && hasExpiry && styles.counterExpiryExpired]}><Ionicons name="time-outline" size={12} color={remainingMs <= 0 && hasExpiry ? C.danger : C.amber} /><Text style={[styles.counterExpiryText, remainingMs <= 0 && hasExpiry && styles.counterExpiryTextExpired]}>{expiryLabel}</Text></View></View>
        {proposal ? <>
          {negotiation.customer_budget_minor != null ? <View style={styles.counterComparisonRow}>
            <View style={styles.counterComparisonCell}><Text style={styles.counterComparisonLabel}>YOUR OFFER</Text><Text style={styles.counterComparisonValue}>{formatNaira(negotiation.customer_budget_minor)}</Text></View>
            <View style={styles.counterComparisonCell}><Text style={styles.counterComparisonLabel}>{proposal.sender_role === "helper" ? "HELPER OFFER" : "YOUR COUNTER"}</Text><Text style={styles.counterComparisonValue}>{formatNaira(proposal.amount_minor)}</Text></View>
          </View> : <View style={styles.counterSuggestedPrice}><Text style={styles.counterComparisonLabel}>SUGGESTED PRICE</Text><Text style={styles.counterComparisonValue}>{formatNaira(proposal.amount_minor)}</Text></View>}
          {difference != null ? <Text style={styles.counterDifference}>{difference > 0 ? "+" : difference < 0 ? "−" : ""}{formatNaira(Math.abs(difference))} compared with your offer</Text> : null}
          {proposal.message ? <Text style={styles.counterHelperReason}>“{proposal.message}”</Text> : null}
        </> : <Text style={styles.cardSub}>{negotiation.customer_budget_minor == null ? "The helper is reviewing your request. They can send a quote in the private chat for you to review." : "The helper can accept your offer or suggest another amount."}</Text>}
        {helperHasCountered ? <Text style={styles.formFootnote}>Review the suggestion and accept it or send a counteroffer in the private chat.</Text> : customerWaiting ? <Text style={styles.formFootnote}>Your counteroffer has been sent. Continue the discussion in the private chat.</Text> : <Text style={styles.formFootnote}>{negotiation.customer_budget_minor == null ? "No price has been set. Wait for the helper's quote, then accept or discuss a different amount." : "You can discuss the details here before agreeing on the price."}</Text>}
        <AppButton label="Open private chat" icon="chatbubble-ellipses-outline" variant="secondary" compact onPress={() => props.onOpenChat(offer.request_offer_id)} />
        <View style={styles.counterOfferNotice}><Ionicons name="shield-checkmark-outline" size={15} color={C.primary} /><Text style={styles.counterOfferNoticeText}>Other helpers can still accept your first offer while you decide.</Text></View>
      </View>;
    })}
    <Text style={styles.formFootnote}>No payment is taken while negotiating. Payment is only requested after the service is completed and you confirm it.</Text>
  </View>;
}

function CustomerRequestDetail(props: { request: ServiceRequest; helper?: typeof HELPERS[number]; review?: ServiceReview; supportCase?: SupportCase; remote?: boolean; negotiation?: RemotePriceNegotiation | null; negotiationLoading?: boolean; onRefreshNegotiation: () => void; onOpenChat: (requestOfferId: string) => void; chatOfferId?: string; completionCode?: string; completionCodeExpiresAt?: string; completionCodeLoading?: boolean; onIssueCompletionCode: () => void; onRefreshStatus: (silent?: boolean) => void; onOpenHelperProfile: () => void; onReportIssue: () => void; onBack: () => void; onDirections: () => void; onConfirm: () => void; onCancel: () => void; onReview: () => void; onSupport: () => void; onPay: () => void; onCallHelper: () => void; onSafety: () => void; onMakeRoutine: () => void }) {
  const request = props.request;
  const service = serviceFor(request.serviceId);
  const assigned = Boolean(request.helperId && request.helperName);
  const journeyActive = ["assigned", "on_the_way", "in_progress"].includes(request.status);
  const statusTitle = request.status === "assigned" ? "Your helper has accepted" : request.status === "on_the_way" ? "Your helper is on the way" : request.status === "in_progress" ? "Your service is in progress" : request.status === "awaiting_confirmation" ? "Review the completed work" : request.status === "completed" ? "Your service is complete" : request.status === "cancelled" ? "Request cancelled" : "Finding your nearby helper";
  const statusDescription = request.status === "assigned" ? "Your helper is confirmed. You can message them and follow their location when it is shared." : request.status === "on_the_way" ? "Follow the latest location shared by your helper while they travel to your address." : request.status === "in_progress" ? "Your helper has started the service. Contact them or support from this screen." : request.status === "awaiting_confirmation" ? "The helper has marked the work ready. Check the service carefully before sharing your private completion code." : request.status === "completed" ? "The service has been marked complete. Review your total and payment status below." : request.status === "cancelled" ? "This request was cancelled. No further matching or job updates will happen." : "We are checking approved helpers by service, coverage area and availability.";
  useEffect(() => {
    if (!props.remote || request.status !== "awaiting_confirmation") return;
    void props.onRefreshStatus(true);
    const timer = setInterval(() => props.onRefreshStatus(true), 15000);
    return () => clearInterval(timer);
  }, [props.remote, request.id, request.status]);
  return (
    <View style={styles.flex}>
      <BackHeader title={journeyActive || request.status === "awaiting_confirmation" ? "Track your request" : "Request details"} onBack={props.onBack} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
        <View style={{ backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}>
            <ServiceIcon service={service} size={25} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.secondary, fontSize: 10, fontWeight: "800", letterSpacing: 0.7 }}>{service.shortName.toUpperCase()} · {request.requestedOn}</Text>
              <Text style={{ color: C.ink, fontSize: 17, fontWeight: "800" }}>{displayRequestTitle(request)}</Text>
            </View>
            <StatusPill status={request.status} />
          </View>
          <View style={{ height: 1, backgroundColor: C.line }} />
          <View style={{ gap: 5 }}>
            <Text style={{ color: C.ink, fontSize: 19, fontWeight: "800" }}>{statusTitle}</Text>
            <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 20 }}>{statusDescription}</Text>
          </View>
          {request.status === "matching" ? <MatchingPulse area={request.area} /> : null}
          {request.status !== "cancelled" ? <ProgressSteps status={request.status} /> : null}
        </View>

        {request.agreedPriceMinor != null ? <View style={{ backgroundColor: C.primarySoft, borderRadius: 17, padding: 15, gap: 5 }}>
          <Text style={{ color: C.primary, fontSize: 10, fontWeight: "800", letterSpacing: 0.6 }}>AGREED SERVICE PRICE</Text>
          <Text style={{ color: C.ink, fontSize: 25, fontWeight: "800" }}>{formatNaira(request.agreedPriceMinor)}</Text>
          <Text style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}>This is the amount agreed with your helper. Payment is requested only after the work is confirmed complete.</Text>
        </View> : request.status === "matching" && props.remote ? <CustomerPriceNegotiationPanel negotiation={props.negotiation} loading={props.negotiationLoading} onRefresh={props.onRefreshNegotiation} onOpenChat={props.onOpenChat} /> : null}

        {assigned ? <View style={{ backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={styles.sectionTitle}>Your helper</Text>
            <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveBadgeText}>Assigned</Text></View>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {request.helperPhotoUrl ? <Image source={{ uri: request.helperPhotoUrl ?? undefined }} style={{ width: 58, height: 58, borderRadius: 19, backgroundColor: C.surfaceMuted }} /> : <Avatar initials={displayPersonInitials(request.helperName ?? undefined, "H")} />}
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.rowTitle}>{displayPersonName(request.helperName ?? undefined, "Your helper")}</Text>
              <Text style={styles.rowSub}>Approved Neighbourhood Help helper</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Ionicons name="shield-checkmark" size={13} color={C.primary} /><Text style={styles.ratingLine}>Identity review completed</Text></View>
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {props.chatOfferId ? <View style={{ flex: 1 }}><AppButton label="Message helper" icon="chatbubble-ellipses-outline" compact variant="secondary" onPress={() => props.onOpenChat(props.chatOfferId!)} /></View> : null}
            {request.helperPhone ? <View style={{ flex: 1 }}><AppButton label="Call helper" icon="call-outline" compact variant="secondary" onPress={props.onCallHelper} /></View> : null}
          </View>
          {props.remote ? <AppButton label="View helper profile" icon="person-circle-outline" compact variant="secondary" onPress={props.onOpenHelperProfile} /> : null}
          <Pressable accessibilityRole="button" onPress={props.onSafety} style={styles.safetyShortcut}><Ionicons name="shield-checkmark-outline" size={16} color={C.primary} /><Text style={styles.safetyShortcutText}>Safety and support</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable>
        </View> : props.helper ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Your helper</Text>
          <View style={styles.helperIdentity}><Avatar initials={props.helper.initials} /><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{displayPersonName(props.helper.name, "Your helper")}</Text><Text style={styles.rowSub}>{props.helper.specialty}</Text><Text style={styles.ratingLine}>★ {props.helper.rating.toFixed(1)} · {props.helper.completedJobs} completed jobs</Text></View><View style={styles.verifiedMark}><Ionicons name="shield-checkmark" size={16} color={C.primary} /></View></View>
        </View> : null}

        {request.helperId ? <View style={{ backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ gap: 2 }}><Text style={styles.sectionTitle}>Live journey</Text><Text style={styles.messageSectionSub}>Your helper’s latest shared position.</Text></View>
            <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveBadgeText}>{request.trackingSource === "device" ? (request.locationSharingActive ? "GPS live" : "Last shared") : request.trackingSource === "simulation" ? "Preview" : "Waiting"}</Text></View>
          </View>
          {(request.customerLocation || request.helperLocation) ? (
            <View style={{ height: 224, borderRadius: 15, overflow: "hidden", backgroundColor: C.surfaceMuted }}>
              <MapView style={styles.nativeMap} region={trackingRegion(request.customerLocation, request.helperLocation)}>
                {request.customerLocation ? <Marker coordinate={{ latitude: request.customerLocation.latitude, longitude: request.customerLocation.longitude }} title="Service address" description={request.address} pinColor={C.primary} /> : null}
                {request.helperLocation ? <Marker coordinate={{ latitude: request.helperLocation.latitude, longitude: request.helperLocation.longitude }} title={request.trackingSource === "device" ? "Helper GPS location" : "Helper preview location"} description={"Updated " + formatTime(request.helperLocation.updatedAt)} pinColor="#D48B3C" /> : null}
              </MapView>
            </View>
          ) : <View style={{ height: 116, borderRadius: 15, backgroundColor: C.surfaceMuted, alignItems: "center", justifyContent: "center", padding: 16, gap: 6 }}>
            <Ionicons name="navigate-circle-outline" size={28} color={C.primary} />
            <Text style={{ color: C.ink, fontSize: 13, fontWeight: "700" }}>Waiting for location sharing</Text>
            <Text style={[styles.cardSub, { textAlign: "center" }]}>The map will update when your helper shares a location for this job.</Text>
          </View>}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}><Ionicons name="location-outline" size={18} color={C.primary} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.rowTitle}>Service destination</Text>
              <Text style={styles.rowSub}>{request.address}</Text>
              <Text style={styles.smallMuted}>{request.area}</Text>
            </View>
          </View>
          {request.helperLocation ? <Text style={styles.smallMuted}>Last update · {formatTime(request.helperLocation.updatedAt)}</Text> : null}
          <View style={{ gap: 6 }}>
            <View style={{ height: 7, borderRadius: 5, backgroundColor: C.surfaceMuted, overflow: "hidden" }}><View style={{ height: 7, width: Math.max(0, Math.min(100, request.trackingProgress || 0)) + "%", borderRadius: 5, backgroundColor: C.primary }} /></View>
            <Text style={styles.smallMuted}>Journey progress · {Math.max(0, Math.min(100, request.trackingProgress || 0))}%</Text>
          </View>
          <AppButton label="Open directions" icon="navigate-outline" variant="secondary" onPress={props.onDirections} />
          <Text style={styles.formFootnote}>A live distance and arrival estimate are not supplied by the current tracking data, so none is shown here.</Text>
        </View> : null}

        <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Service details</Text>
          <DetailRow label="Service" value={service.name} />
          <DetailRow label="Address" value={request.address} />
          <DetailRow label="Area" value={request.area} />
          <DetailRow label="Preferred time" value={request.preferredWindow} />
          {request.scheduledAt ? <DetailRow label="Scheduled for" value={new Date(request.scheduledAt).toLocaleString()} /> : null}
          <DetailRow label="Instructions" value={request.description} />
        </View>

        {request.status === "awaiting_confirmation" ? <View style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.primary, borderRadius: 19, padding: 16, gap: 11 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}><Ionicons name="checkmark-circle-outline" size={19} color={C.primary} /></View>
            <View style={{ flex: 1, gap: 2 }}><Text style={styles.sectionTitle}>Check the work before confirming</Text><Text style={styles.smallMuted}>The helper has marked this job ready.</Text></View>
          </View>
          <Text style={styles.cardSub}>Make sure the agreed service is complete and satisfactory. Your private code lets the helper confirm completion. Never share it before you have checked the work.</Text>
          {props.remote ? <>
            <AppButton label="Refresh completion status" icon="refresh-outline" variant="secondary" compact onPress={props.onRefreshStatus} />
            {props.completionCode ? <View style={{ backgroundColor: C.primarySoft, borderRadius: 15, padding: 15, alignItems: "center", gap: 6 }}>
              <Text style={styles.codeEyebrow}>YOUR PRIVATE COMPLETION CODE</Text>
              <Text style={styles.codeValue}>{props.completionCode.slice(0, 3) + " " + props.completionCode.slice(3)}</Text>
              <Text style={[styles.codeHelp, { textAlign: "center" }]}>Share this directly with your helper after checking the service. It expires {props.completionCodeExpiresAt ? new Date(props.completionCodeExpiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "soon"}.</Text>
              <AppButton label="Copy completion code" icon="copy-outline" compact variant="secondary" onPress={() => {
                void Clipboard.setStringAsync(props.completionCode!).then(() => {
                  Alert.alert("Code copied", "Your private completion code has been copied. Share it only after checking the work.");
                }).catch(() => {
                  Alert.alert("Copy failed", "The code could not be copied. Please try again.");
                });
              }} />
            </View> : <>
              <View style={{ padding: 12, backgroundColor: C.surfaceMuted, borderRadius: 13 }}><Text style={styles.cardSub}>Generate the private code after you have inspected the work.</Text></View>
              <AppButton label="Generate completion code" icon="key-outline" loading={props.completionCodeLoading} onPress={props.onIssueCompletionCode} />
            </>}
          </> : <>
            <View style={{ backgroundColor: C.primarySoft, borderRadius: 15, padding: 15, alignItems: "center", gap: 6 }}>
              <Text style={styles.codeEyebrow}>DEMO COMPLETION CODE</Text>
              <Text style={styles.codeValue}>{request.completionCode ? request.completionCode.slice(0, 3) + " " + request.completionCode.slice(3) : "Unavailable"}</Text>
              <Text style={[styles.codeHelp, { textAlign: "center" }]}>Local preview only. Live requests use a server-generated one-time code.</Text>
              {request.completionCode ? <AppButton label="Copy demo code" icon="copy-outline" compact variant="secondary" onPress={() => {
                void Clipboard.setStringAsync(request.completionCode!).then(() => {
                  Alert.alert("Code copied", "The demo completion code has been copied.");
                }).catch(() => {
                  Alert.alert("Copy failed", "The code could not be copied. Please try again.");
                });
              }} /> : null}
            </View>
            <AppButton label="Confirm demo completion" icon="checkmark-circle-outline" disabled={!customerCanConfirmCompletion(request)} onPress={props.onConfirm} />
          </>}
        </View> : null}

        {request.status === "completed" ? <View style={styles.completedServiceHero}>
          <View style={styles.completedServiceIcon}><Ionicons name="checkmark" size={25} color="#FFFFFF" /></View>
          <Text style={styles.completedServiceTitle}>Service completed</Text>
          <Text style={styles.completedServiceText}>Your helper has confirmed the job. Thank you for using Neighbourhood Help.</Text>
        </View> : null}
        {request.status === "completed" && request.paymentState === "unpaid" ? <View style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.primary, borderRadius: 18, padding: 15, gap: 9 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={styles.sectionTitle}>Payment due</Text><View style={styles.pendingBadge}><Text style={styles.pendingBadgeText}>UNPAID</Text></View>
          </View>
          {request.agreedPriceMinor != null ? <View style={{ gap: 3 }}><Text style={styles.smallMuted}>AGREED SERVICE PRICE</Text><Text style={{ color: C.ink, fontSize: 23, fontWeight: "800" }}>{formatNaira(request.agreedPriceMinor)}</Text></View> : null}
          <Text style={styles.cardSub}>Open the secure payment screen to review the final total and complete payment through the configured Paystack checkout.</Text>
          <AppButton label="Review total and pay securely" icon="card-outline" onPress={props.onPay} />
        </View> : null}
        {request.paymentState === "paid" ? <View style={styles.noticeBox}><Ionicons name="checkmark-circle" size={18} color={C.primary} /><Text style={styles.noticeText}>Payment confirmed for this completed service. Thank you.</Text></View> : null}
        {request.paymentState === "refund_pending" ? <View style={styles.noticeBox}><Ionicons name="alert-circle-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>Payment received, but this request could not proceed. A refund has been queued for review.</Text></View> : null}
        {request.paymentState === "unpaid" && request.status !== "completed" && request.status !== "cancelled" ? <View style={styles.noticeBox}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={styles.noticeText}>No payment is taken while a helper travels or works. Payment is requested only after the service is confirmed complete.</Text></View> : null}

        {request.status === "completed" && request.helperId ? <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Your feedback</Text>
          {props.review ? <><View style={styles.savedReviewStars}>{[1, 2, 3, 4, 5].map((star) => <Ionicons key={star} name={star <= props.review!.rating ? "star" : "star-outline"} size={18} color="#C58B37" />)}</View><Text style={styles.cardSub}>{props.review.comment || "No written comment added."}</Text><Text style={styles.smallMuted}>Saved {new Date(props.review.submittedAt).toLocaleDateString()}</Text></> : <Text style={styles.cardSub}>How did the service go? Leave a rating and a note about your experience.</Text>}
          <AppButton label={props.review ? "Edit your review" : "Rate this service"} icon="star-outline" variant="secondary" onPress={props.onReview} />
          <AppButton label="Make it a routine" icon="repeat-outline" onPress={props.onMakeRoutine} />
        </View> : null}
        {["matching", "assigned"].includes(request.status) ? <AppButton label="Cancel request" variant="danger" icon="close-circle-outline" onPress={props.onCancel} /> : null}
        <View style={styles.issueReportCard}>
          <View style={{ flex: 1 }}><Text style={styles.issueReportTitle}>{props.supportCase ? "Issue report recorded" : "Something not right?"}</Text><Text style={styles.issueReportDetail}>{props.supportCase ? props.supportCase.category + " · " + props.supportCase.status.toUpperCase() : "Record a problem about this specific service request."}</Text></View>
          <AppButton label={props.supportCase ? "View report" : "Report issue"} compact variant="secondary" icon="flag-outline" onPress={props.onReportIssue} />
        </View>
        {request.status !== "completed" && request.status !== "cancelled" ? <AppButton label="Contact support" variant="secondary" icon="chatbubble-ellipses-outline" onPress={props.onSupport} /> : null}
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
                    {request.customerLocation ? <Marker coordinate={{ latitude: request.customerLocation.latitude, longitude: request.customerLocation.longitude }} title="Customer destination" description={request.address} pinColor={C.primary} /> : null}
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

function PublicHelperProfileScreen({ profile, loading, fallbackName, onBack }: {
  profile: RemotePublicHelperProfile | null;
  loading: boolean;
  fallbackName: string;
  onBack: () => void;
}) {
  const helper = profile?.helper;
  return <View style={styles.flex}>
    <BackHeader title="Helper profile" onBack={onBack} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      {loading ? <View style={{ paddingVertical: 48, alignItems: "center", gap: 12 }}><ActivityIndicator color={C.primary} size="large" /><Text style={styles.cardSub}>Loading verified helper profile…</Text></View> : helper ? <>
        <View style={{ backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 18, alignItems: "center", gap: 8 }}>
          <Avatar initials={displayPersonInitials(helper.name || fallbackName, "H")} />
          <Text style={{ color: C.ink, fontSize: 21, fontWeight: "800", textAlign: "center" }}>{helper.name || fallbackName}</Text>
          <Text style={styles.rowSub}>{helper.specialty || "Verified service provider"}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Ionicons name="shield-checkmark" size={15} color={C.primary} /><Text style={styles.ratingLine}>Approved Neighbourhood Help helper</Text></View>
          <View style={{ flexDirection: "row", alignSelf: "stretch", borderTopWidth: 1, borderTopColor: C.line, marginTop: 8, paddingTop: 14 }}>
            <View style={{ flex: 1, alignItems: "center", gap: 3 }}><Text style={{ color: C.ink, fontSize: 22, fontWeight: "800" }}>{helper.completed_jobs}</Text><Text style={styles.smallMuted}>Completed jobs</Text></View>
            <View style={{ width: 1, backgroundColor: C.line }} />
            <View style={{ flex: 1, alignItems: "center", gap: 3 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Ionicons name="star" size={17} color="#C58B37" /><Text style={{ color: C.ink, fontSize: 22, fontWeight: "800" }}>{helper.rating_count ? helper.rating_average.toFixed(1) : "—"}</Text></View><Text style={styles.smallMuted}>{helper.rating_count} ratings</Text></View>
          </View>
        </View>
        <View style={styles.detailCard}>
          <Text style={styles.sectionTitle}>Services offered</Text>
          {profile.services.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{profile.services.map((service) => <View key={service} style={{ backgroundColor: C.primarySoft, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 8 }}><Text style={{ color: C.primary, fontSize: 12, fontWeight: "700" }}>{service}</Text></View>)}</View> : <Text style={styles.cardSub}>No approved services are listed yet.</Text>}
        </View>
        <View style={styles.detailCard}>
          <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Customer reviews</Text><Text style={styles.smallMuted}>{profile.reviews.length} shown</Text></View>
          {profile.reviews.length ? profile.reviews.map((review) => <View key={review.id} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, gap: 7 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>{[1,2,3,4,5].map((star) => <Ionicons key={star} name={star <= review.rating ? "star" : "star-outline"} size={15} color="#C58B37" />)}</View>
              <Text style={styles.smallMuted}>{new Date(review.created_at).toLocaleDateString("en-NG")}</Text>
            </View>
            <Text style={styles.cardSub}>{review.comment?.trim() || "No written comment was added."}</Text>
            <Text style={styles.smallMuted}>Customer review</Text>
          </View>) : <Text style={styles.cardSub}>This helper has no approved public reviews yet. New reviews appear here after moderation.</Text>}
        </View>
      </> : <EmptyState icon="person-circle-outline" title="Profile unavailable" detail="This helper profile could not be loaded. Return to your request and try again." />}
    </ScrollView>
  </View>;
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
  onPreferences?: () => void;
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
  const liveTitle = (notification: RemoteNotification) => {
    const kind = notification.kind;
    if (kind === "helper_application.decision_recorded") {
      if (notification.payload_reference?.decision === "rejected") return "Helper application rejected";
      if (notification.payload_reference?.decision === "more_information_required") return "Changes requested for your helper application";
      if (notification.payload_reference?.decision === "approved") return "Helper application approved";
    }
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
      "helper_evidence.uploaded": "Identity document uploaded",
      "helper_evidence.reviewed": "Verification document reviewed",
      "helper.availability_changed": "Helper availability updated",
    };
    return titles[kind] ?? kind.replaceAll(".", " ").replaceAll("_", " ");
  };
  const liveDetail = (notification: RemoteNotification) => {
    const aggregateType = notification.payload_reference?.aggregateType;
    const reviewerNote = notification.payload_reference?.reviewerNote;
    if (aggregateType === "helper_application" && typeof reviewerNote === "string" && reviewerNote.trim()) return reviewerNote;
    return aggregateType === "service_request" ? "Service request update"
      : aggregateType === "helper_application" ? "An admin sent feedback. Tap to read the note and update your application."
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
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{liveTitle(notification)}</Text><Text style={styles.rowSub}>{liveDetail(notification)}</Text><Text style={styles.smallMuted}>{new Date(notification.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text></View>
          {!notification.read_at ? <View style={styles.notificationUnreadDot} /> : null}
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </Pressable>
      ))}</> : null}
      {earlierNotifications.length ? <><Text style={styles.notificationGroupHeading}>Earlier</Text>{earlierNotifications.map((notification) => (
        <Pressable accessibilityRole="button" key={notification.id} onPress={() => props.onOpenRemote(notification)} style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed, !notification.read_at && styles.notificationUnread]}>
          <View style={styles.notificationIcon}><Ionicons name={notification.kind.includes("offer") ? "briefcase-outline" : notification.kind.includes("application") || notification.kind.includes("evidence") ? "shield-checkmark-outline" : notification.kind.includes("completed") ? "checkmark-circle-outline" : "notifications-outline"} size={21} color={C.primary} /></View>
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{liveTitle(notification)}</Text><Text style={styles.rowSub}>{liveDetail(notification)}</Text><Text style={styles.smallMuted}>{new Date(notification.created_at).toLocaleDateString([], { day: "numeric", month: "short" })} · {new Date(notification.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text></View>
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
      {props.onPreferences ? <AppButton label="Manage preferences" icon="options-outline" variant="secondary" onPress={props.onPreferences} /> : null}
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

function AddressesScreen(props: {
  addresses: string[];
  records: RemoteCustomerAddress[];
  serviceAreas: RemoteServiceArea[];
  isLiveCustomer: boolean;
  onBack: () => void;
  onAdd: (address: string) => void;
  onUpdate: (oldAddress: string, nextAddress: string) => void;
  onSetDefault: (address: string) => void;
  onRemove: (address: string) => void;
  onSaveRemote: (input: { addressId?: string | null; label?: string | null; addressLine: string; area: string; instructions?: string | null }) => Promise<void>;
  onSetDefaultRemote: (addressId: string) => Promise<void>;
  onRemoveRemote: (addressId: string) => Promise<void>;
}) {
  const [address, setAddress] = useState("");
  const [editingAddress, setEditingAddress] = useState<string | null>(null);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [locationArea, setLocationArea] = useState("");
  const [areaName, setAreaName] = useState("");
  const [label, setLabel] = useState("Home");
  const [instructions, setInstructions] = useState("");
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locationDenied, setLocationDenied] = useState(false);
  const savedItems = props.isLiveCustomer
    ? props.records
    : props.addresses.map((addressLine, index) => ({
        id: "local-" + index, label: index === 0 ? "Home" : index === 1 ? "Work" : "Saved location " + (index + 1),
        address_line: addressLine, area: null, area_id: "", instructions: null,
        is_default: index === 0, created_at: "", updated_at: "",
      }));
  const resetEditor = () => {
    setEditingAddress(null); setEditingRecordId(null); setAddress(""); setAreaName("");
    setLocationArea(""); setLabel("Home"); setInstructions(""); setPoint(null);
  };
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
        const detectedArea = city && city.toLowerCase() !== neighbourhood.toLowerCase() ? neighbourhood + ", " + city : neighbourhood;
        const street = [first.name, first.street, first.district, first.city, first.region]
          .filter((value, index, all): value is string => Boolean(value) && all.indexOf(value) === index).join(", ");
        setLocationArea(detectedArea);
        setAddress(street || detectedArea);
        const supportedArea = props.serviceAreas.find((item) => item.name.toLowerCase() === detectedArea.toLowerCase());
        setAreaName(supportedArea?.name ?? "");
      } else {
        setLocationArea("Current location");
        setAreaName("");
      }
    } catch {
      setLocationDenied(true);
      Alert.alert("Location unavailable", "Turn on Location on your phone and try again, or enter the address manually.");
    } finally { setLocating(false); }
  };
  const saveAddress = async () => {
    const value = address.trim().replace(/\s+/g, " ");
    if (value.length < 6) { Alert.alert("Add a fuller address", "Include a house or building number, street and a nearby landmark."); return; }
    if (props.isLiveCustomer && !props.serviceAreas.some((item) => item.name.toLowerCase() === areaName.trim().toLowerCase())) {
      Alert.alert("Choose a supported area", "Select the neighbourhood where this address is located. Only active Neighbourhood Help service areas can be saved.");
      return;
    }
    if (savedItems.some((item) => item.address_line !== editingAddress && item.address_line.toLowerCase() === value.toLowerCase())) {
      Alert.alert("Address already saved", "This address is already in your saved locations."); return;
    }
    setSaving(true);
    try {
      if (props.isLiveCustomer) {
        await props.onSaveRemote({
          addressId: editingRecordId, label: label.trim() || "Other",
          addressLine: value, area: areaName, instructions: instructions.trim() || null,
        });
      } else if (editingAddress) props.onUpdate(editingAddress, value);
      else props.onAdd(value);
      resetEditor();
      if (!props.isLiveCustomer) Alert.alert("Address saved", "This address is available in your local preview.");
    } catch (error) {
      Alert.alert("Address not saved", backendErrorMessage(error, "Please try again."));
    } finally { setSaving(false); }
  };
  const beginEdit = (item: RemoteCustomerAddress | (typeof savedItems)[number]) => {
    setEditingAddress(item.address_line);
    setEditingRecordId(props.isLiveCustomer ? item.id : null);
    setAddress(item.address_line);
    setAreaName(item.area ?? "");
    setLocationArea(item.area ?? "");
    setLabel(item.label ?? "Home");
    setInstructions(item.instructions ?? "");
    setPoint(null);
  };
  return <View style={styles.flex}>
    <BackHeader title="Saved addresses" onBack={props.onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subPageContent}>
      <Text style={styles.formTitle}>Your places</Text>
      <Text style={styles.formSubtitle}>Save the places where you regularly need help. Add a landmark or gate detail so your helper can find you.</Text>
      <View style={styles.addressPrivacyNote}><Ionicons name="shield-checkmark-outline" size={17} color={C.primary} /><Text style={styles.noticeText}>Your full address is shared with a helper only after they accept your request.</Text></View>
      <SectionHeading title="Saved locations" />
      {savedItems.length ? savedItems.map((item, index) => <View key={item.id ?? item.address_line} style={styles.savedAddressCard}>
        <View style={styles.savedAddressIcon}><Ionicons name={item.is_default ? "home-outline" : index === 1 ? "briefcase-outline" : "location"} size={19} color={C.primary} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.savedAddressLabel}>{item.label || "Saved location " + (index + 1)}{item.is_default ? " · Default" : ""}</Text>
          <Text style={styles.savedAddressValue}>{item.address_line}</Text>
          {item.area ? <Text style={styles.smallMuted}>{item.area}</Text> : null}
          <View style={styles.savedAddressActions}>
            <Pressable accessibilityRole="button" onPress={() => beginEdit(item)} style={styles.savedAddressAction}>
              <Ionicons name="create-outline" size={13} color={C.primary} /><Text style={styles.savedAddressActionText}>Edit</Text>
            </Pressable>
            {!item.is_default ? <Pressable accessibilityRole="button" onPress={() => {
              if (props.isLiveCustomer) void props.onSetDefaultRemote(item.id).catch((error) => Alert.alert("Could not change default", backendErrorMessage(error, "Please try again.")));
              else props.onSetDefault(item.address_line);
            }} style={styles.savedAddressAction}>
              <Ionicons name="star-outline" size={13} color={C.primary} /><Text style={styles.savedAddressActionText}>Set as default</Text>
            </Pressable> : null}
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={"Remove address " + item.address_line} onPress={() => Alert.alert("Remove saved address?", item.address_line, [
          { text: "Keep", style: "cancel" },
          { text: "Remove", style: "destructive", onPress: () => {
            if (editingAddress === item.address_line) resetEditor();
            if (props.isLiveCustomer) void props.onRemoveRemote(item.id).catch((error) => Alert.alert("Could not remove address", backendErrorMessage(error, "Please try again.")));
            else props.onRemove(item.address_line);
          } },
        ])} hitSlop={8} style={styles.savedAddressRemove}><Ionicons name="trash-outline" size={17} color={C.danger} /></Pressable>
      </View>) : <View style={styles.addressEmptyCard}><Ionicons name="map-outline" size={24} color={C.primary} /><Text style={styles.cardTitle}>No saved locations yet</Text><Text style={styles.cardSub}>Add your home, workplace or another address to use it faster next time.</Text></View>}
      <SectionHeading title={editingAddress ? "Edit saved location" : "Add a new location"} />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: locating }} disabled={locating} onPress={useCurrentLocation} style={styles.currentLocationAction}>
        <View style={styles.currentLocationIcon}><Ionicons name="locate-outline" size={20} color={C.primary} /></View>
        <View style={{ flex: 1 }}><Text style={styles.currentLocationTitle}>{locating ? "Finding your location…" : point ? "Current location detected" : "Use my current location"}</Text><Text style={styles.currentLocationSub}>{locationArea || "Use GPS to fill your street and neighbourhood"}</Text></View>
        <Ionicons name="chevron-forward" size={16} color={C.subtle} />
      </Pressable>
      {locationDenied ? <AppButton label="Open phone location settings" icon="settings-outline" variant="secondary" onPress={() => { void Linking.openSettings().catch(() => Alert.alert("Settings", "Open Settings → Apps → Neighbourhood Help → Permissions → Location.")); }} /> : null}
      {point ? <View style={styles.addressMapWrap}><MapView style={styles.addressMap} region={{ ...point, latitudeDelta: 0.006, longitudeDelta: 0.006 }} scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}><Marker coordinate={point} title="Your current location" description={locationArea} pinColor={C.primary} /></MapView><View style={styles.addressMapCaption}><Ionicons name="checkmark-circle" size={15} color={C.primary} /><Text style={styles.addressMapCaptionText}>{locationArea || "GPS location detected"}</Text></View></View> : null}
      <Text style={styles.inputLabel}>House, flat, street or landmark</Text>
      <TextInput accessibilityLabel="New saved address" value={address} onChangeText={setAddress} autoCapitalize="words" style={styles.textInput} placeholder="e.g. Flat 4, 14 Borno Way, Alagomeji" placeholderTextColor={C.subtle} />
      <Text style={styles.addressHelperNote}>Include your building number and a nearby landmark or gate instruction.</Text>
      {props.isLiveCustomer ? <>
        <Text style={styles.inputLabel}>Neighbourhood / service area</Text>
        <Text style={styles.formFootnote}>Choose the service area that covers this address. A GPS result is only a suggestion until you select a supported area.</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 9 }}>
          {props.serviceAreas.map((area) => <Pressable key={area.id} onPress={() => setAreaName(area.name)} style={{ borderWidth: 1, borderColor: areaName === area.name ? C.primary : C.line, backgroundColor: areaName === area.name ? C.primarySoft : C.surface, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 9 }}>
            <Text style={{ color: areaName === area.name ? C.primaryDark : C.secondary, fontSize: 12, fontWeight: "700" }}>{area.name}</Text>
          </Pressable>)}
        </View>
        <Text style={styles.inputLabel}>Address label</Text>
        <TextInput accessibilityLabel="Address label" value={label} onChangeText={setLabel} autoCapitalize="words" style={styles.textInput} placeholder="Home, Work or Other" placeholderTextColor={C.subtle} />
        <Text style={styles.inputLabel}>Gate / access instructions (optional)</Text>
        <TextInput accessibilityLabel="Address instructions" value={instructions} onChangeText={setInstructions} style={[styles.textInput, { minHeight: 76, textAlignVertical: "top" }]} multiline placeholder="How should your helper find the entrance?" placeholderTextColor={C.subtle} />
      </> : null}
      <AppButton label={saving ? "Saving address…" : editingAddress ? "Save changes" : "Save address"} icon={editingAddress ? "checkmark" : "add"} disabled={!address.trim() || locating || saving} loading={saving} onPress={() => { void saveAddress(); }} />
      {editingAddress ? <AppButton label="Cancel editing" variant="quiet" disabled={saving} onPress={resetEditor} /> : null}
    </ScrollView>
  </View>;
}

function ProfileEditScreen(props: {
  name: string; email: string; phone: string; isLiveCustomer?: boolean;
  onBack: () => void; onSave: (name: string, email: string, phone: string) => Promise<void> | void;
}) {
  const [name, setName] = useState(props.name);
  const [email, setEmail] = useState(props.email);
  const [phone, setPhone] = useState(props.phone);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setName(props.name); setEmail(props.email); setPhone(props.phone);
  }, [props.name, props.email, props.phone]);
  const save = async () => {
    const emailValue = email.trim();
    const validEmail = /^[A-Z0-9._%+-]+@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?[.])+[A-Z]{2,}$/i.test(emailValue);
    const phoneValue = phone.trim();
    const phoneDigits = phoneValue.split("").filter((character) => character >= "0" && character <= "9").length;
    const validPhone = !phoneValue || (/^[+]?[0-9][0-9 ()-]*$/.test(phoneValue) && phoneDigits >= 7 && phoneDigits <= 15);
    if (name.trim().length < 2 || name.trim().length > 100 || !validEmail) {
      Alert.alert("Check your details", "Enter your full name and a valid email address."); return;
    }
    if (!validPhone) {
      Alert.alert("Check your phone number", "Enter a phone number with 7–15 digits, such as +234 801 234 5678, or leave it blank."); return;
    }
    setSaving(true);
    try { await props.onSave(name.trim(), emailValue.toLowerCase(), phoneValue); }
    catch (error) { Alert.alert("Profile not saved", backendErrorMessage(error, "Please try again.")); }
    finally { setSaving(false); }
  };
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><BackHeader title="Edit profile" onBack={props.onBack} /><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.subPageContent}>
    <Text style={styles.inputLabel}>Full name</Text><TextInput accessibilityLabel="Full name" value={name} onChangeText={setName} autoCapitalize="words" style={styles.textInput} placeholder="Your name" placeholderTextColor={C.subtle} />
    <Text style={styles.inputLabel}>Email address</Text><TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={styles.textInput} placeholder="you@example.com" placeholderTextColor={C.subtle} />
    <Text style={styles.inputLabel}>Phone number (optional)</Text><TextInput accessibilityLabel="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" style={styles.textInput} placeholder="+234 801 234 5678" placeholderTextColor={C.subtle} />
    <AppButton label={saving ? "Saving changes…" : "Save changes"} loading={saving} disabled={saving} onPress={() => { void save(); }} />
    <Text style={styles.formFootnote}>{props.isLiveCustomer ? "Name and phone are saved to your account. An email change takes effect only after you confirm the verification message from Supabase." : "Changes in this preview are stored locally on this device."}</Text>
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
  scrollContent: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 34 },
  subPageContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 },
  homeTopRow: { flexDirection: "row", alignItems: "center", marginBottom: 18 },
  eyebrow: { color: C.primary, fontSize: 10, letterSpacing: 1.5, fontWeight: "800", marginBottom: 7 },
  homeTitle: { color: C.ink, fontSize: 25, lineHeight: 32, fontWeight: "800", letterSpacing: -0.55 },
  homeSub: { color: C.secondary, fontSize: 13, marginTop: 4 },
  locationLine: { flexDirection: "row", alignItems: "center", marginTop: 7, gap: 5 },
  locationText: { color: C.secondary, fontSize: 12, fontWeight: "600" },
  homeActions: { flexDirection: "row", alignItems: "center", gap: 9 },
  iconButton: { width: 48, height: 48, borderRadius: 16, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line, shadowColor: "#102E22", shadowOpacity: 0.035, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  avatar: { width: 44, height: 44, borderRadius: 16, backgroundColor: C.primarySoft, justifyContent: "center", alignItems: "center" },
  avatarText: { color: C.primaryDark, fontSize: 14, fontWeight: "800" },
  heroCard: { backgroundColor: C.primaryDark, borderRadius: 24, padding: 20, overflow: "hidden", marginBottom: 24, position: "relative" },
  heroBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  heroBadgeText: { color: "#E6F3EB", fontSize: 9, letterSpacing: 1.2, fontWeight: "800" },
  heroTitle: { color: "#FFFFFF", fontSize: 21, lineHeight: 27, fontWeight: "700", maxWidth: "78%" },
  heroDescription: { color: "#DDEBE3", fontSize: 13, lineHeight: 19, maxWidth: "78%", marginTop: 7, marginBottom: 15 },
  heroDecoration: { position: "absolute", right: 12, bottom: 23, opacity: 0.22, transform: [{ rotate: "-12deg" }] },
  button: { minHeight: 54, borderRadius: 16, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8 },
  buttonPrimary: { backgroundColor: C.primary },
  buttonSecondary: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  buttonQuiet: { backgroundColor: C.surfaceMuted },
  buttonDanger: { backgroundColor: C.dangerSoft },
  buttonDisabled: { opacity: 0.45 },
  buttonCompact: { minHeight: 48, borderRadius: 13, paddingHorizontal: 15, marginTop: 0 },
  buttonText: { color: C.ink, fontSize: 14, fontWeight: "700", letterSpacing: 0.05 },
  buttonTextPrimary: { color: "#FFFFFF" },
  buttonTextDanger: { color: C.danger },
  buttonTextCompact: { fontSize: 12, fontWeight: "700" },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 24, marginBottom: 13 },
  sectionTitle: { color: C.ink, fontSize: 16, fontWeight: "700", letterSpacing: -0.15 },
  sectionAction: { color: C.primary, fontSize: 12, fontWeight: "700" },
  quantityRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line, marginBottom: 12 },
  quantityStepper: { flexDirection: "row", alignItems: "center", gap: 12 },
  quantityButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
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
  requestStepEyebrow: { color: C.primary, fontSize: 10, fontWeight: "800", letterSpacing: 1, marginBottom: 8 },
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
  catalogueModeText: { fontSize: 10, fontWeight: "800" },
  catalogueModeTextOffer: { color: C.primary },
  catalogueModeTextQuote: { color: C.amber },
  catalogueArrival: { color: C.secondary, fontSize: 11, fontWeight: "600" },
  catalogueFootnote: { color: C.secondary, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 18 },
  homeSearch: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, borderRadius: 17, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 10 },
  homeSearchInput: { flex: 1, minHeight: 48, color: C.ink, fontSize: 14, paddingVertical: 8 },
  homeTrustLine: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 7, paddingHorizontal: 3 },
  homeTrustText: { color: C.secondary, fontSize: 10, fontWeight: "600" },
  homeTrustDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: C.subtle, marginHorizontal: 2 },
  activeRequestCard: { backgroundColor: C.primarySoft, borderRadius: 20, padding: 16, marginTop: 12, borderWidth: 1, borderColor: C.line },
  activeRequestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  activeRequestEyebrow: { color: C.primary, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  activeRequestLiveDot: { width: 8, height: 8, borderRadius: 5, backgroundColor: C.primary },
  activeRequestTitle: { color: C.ink, fontSize: 16, lineHeight: 22, fontWeight: "800", marginTop: 9 },
  activeRequestDescription: { color: C.secondary, fontSize: 11, marginTop: 4 },
  activeRequestHelperRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12, marginTop: 11, borderTopWidth: 1, borderTopColor: C.line },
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
  homeServiceTile: { width: "48.2%", minHeight: 96, borderRadius: 19, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", paddingHorizontal: 9, paddingVertical: 12, gap: 8 },
  homeServiceLabel: { color: C.ink, fontSize: 12, fontWeight: "700" },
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
  routineHintDismiss: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.7)" },
  messageSegments: { flexDirection: "row", backgroundColor: C.surfaceMuted, padding: 4, borderRadius: 14, marginBottom: 14 },
  messageSegment: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  messageSegmentActive: { backgroundColor: C.surface, elevation: 1 },
  messageSegmentText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  messageSegmentTextActive: { color: C.primary },
  helperContactActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  safetyShortcut: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 4, marginTop: 8 },
  safetyShortcutText: { flex: 1, color: C.primary, fontSize: 11, fontWeight: "800" },
  helperContactCard: { flexDirection: "row", alignItems: "center", gap: 9, padding: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, marginBottom: 9 },
  helperContactAvatar: { width: 43, height: 43, borderRadius: 22, backgroundColor: C.surfaceMuted },
  helperContactName: { color: C.ink, fontSize: 12, fontWeight: "800" },
  helperContactDetail: { color: C.secondary, fontSize: 10, marginTop: 2 },
  helperContactStatus: { color: C.primary, fontSize: 9, fontWeight: "700", marginTop: 3 },
  helperContactAction: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  helperWhatsAppAction: { width: 44, height: 44, borderRadius: 14, backgroundColor: "#25A45A", alignItems: "center", justifyContent: "center" },
  messageEmptyCard: { alignItems: "center", padding: 20, borderWidth: 1, borderColor: C.line, borderRadius: 17, backgroundColor: C.surface, marginBottom: 15 },
  messageEmptyIcon: { width: 50, height: 50, borderRadius: 16, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  messageSectionSub: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 4, marginBottom: 9 },
  supportTopicsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  supportTopicChip: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, flexDirection: "row", alignItems: "center", gap: 6 },
  supportTopicText: { color: C.ink, fontSize: 10, fontWeight: "700" },
  supportCaseCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 8 },
  supportCaseSelected: { borderColor: C.primary, borderWidth: 1.5 },
  supportConversationHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, marginBottom: 8 },
  supportOnlinePill: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: C.primarySoft },
  supportOnlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary },
  supportOnlineText: { color: C.primary, fontSize: 9, fontWeight: "800" },
  supportMessageBubble: { alignSelf: "flex-start", maxWidth: "88%", padding: 11, borderRadius: 15, borderTopLeftRadius: 5, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, marginBottom: 8 },
  supportMessageMine: { alignSelf: "flex-end", backgroundColor: C.primarySoft, borderColor: C.line, borderTopLeftRadius: 15, borderTopRightRadius: 5 },
  supportMessageAuthor: { color: C.secondary, fontSize: 9, marginBottom: 4 },
  supportMessageText: { color: C.ink, fontSize: 12, lineHeight: 17 },
  helpSearch: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 12, marginBottom: 14 },
  helpSearchInput: { flex: 1, minHeight: 46, color: C.ink, fontSize: 12, paddingVertical: 7 },
  helpTopicLabel: { color: C.secondary, fontSize: 9, fontWeight: "800", letterSpacing: 1, marginBottom: 8 },
  helpTopicGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  helpTopicCard: { minHeight: 44, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, flexDirection: "row", alignItems: "center", gap: 6 },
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
  savedAddressAction: { minHeight: 44, paddingHorizontal: 10, borderRadius: 10, backgroundColor: C.primarySoft, flexDirection: "row", alignItems: "center", gap: 4 },
  savedAddressActionText: { color: C.primary, fontSize: 9, fontWeight: "800" },
  savedAddressValue: { color: C.ink, fontSize: 11, lineHeight: 16, fontWeight: "600" },
  savedAddressRemove: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.dangerSoft, alignItems: "center", justifyContent: "center" },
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
  accountProfileAvatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.primarySoft, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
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
  activitySegment: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: "center", justifyContent: "center" },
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
  progressTrack: { height: 5, borderRadius: 5, backgroundColor: C.surfaceMuted, overflow: "hidden", marginTop: 14, marginBottom: 9 },
  progressFill: { height: "100%", borderRadius: 5, backgroundColor: C.primary },
  cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 13 },
  priceTotal: { color: C.ink, fontSize: 22, fontWeight: "800", letterSpacing: -0.5 },
  cardTitle: { color: C.ink, fontSize: 15, fontWeight: "700", lineHeight: 21 },
  cardSub: { color: C.secondary, fontSize: 13, lineHeight: 20, marginTop: 4 },
  smallMuted: { color: C.subtle, fontSize: 11, lineHeight: 16 },
  linkText: { color: C.primary, fontSize: 11, fontWeight: "700" },
  simpleCard: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  routinePreview: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, padding: 12, borderRadius: 15, borderWidth: 1, borderColor: C.line, marginBottom: 8 },
  rowTitle: { color: C.ink, fontSize: 13, fontWeight: "700" },
  rowSub: { color: C.secondary, fontSize: 12, lineHeight: 17, marginTop: 3 },
  screenHeading: { flexDirection: "row", alignItems: "center", paddingBottom: 16, marginBottom: 4, gap: 12 },
  screenTitle: { color: C.ink, fontSize: 28, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  screenSubtitle: { color: C.secondary, fontSize: 13, lineHeight: 19, marginTop: 5 },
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
  backButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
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
  textInput: { minHeight: 54, borderRadius: 15, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 14, paddingVertical: 13, color: C.ink, fontSize: 14, marginBottom: 5 },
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
  formFootnote: { color: C.subtle, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 11 },
  detailIntro: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, marginBottom: 8 },
  detailCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 19, padding: 16, marginBottom: 12 },
  progressSteps: { marginTop: 17, paddingLeft: 2 },
  progressStep: { minHeight: 36, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  progressStepDot: { width: 17, height: 17, borderRadius: 9, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", zIndex: 1 },
  progressStepDone: { backgroundColor: C.primary, borderColor: C.primary },
  progressStepLine: { position: "absolute", left: 7, top: 16, height: 21, width: 2, backgroundColor: C.line },
  progressStepLineDone: { backgroundColor: C.primary },
  progressStepText: { color: C.subtle, fontSize: 11, marginTop: 1 },
  progressStepTextDone: { color: C.ink, fontWeight: "700" },
  detailRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line },
  detailLabel: { color: C.subtle, fontSize: 11, width: 92 },
  detailValue: { flex: 1, color: C.ink, fontSize: 12, lineHeight: 17 },
  helperIdentity: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 13 },
  ratingLine: { color: C.amber, fontSize: 10, fontWeight: "600", marginTop: 5 },
  verifiedMark: { width: 31, height: 31, borderRadius: 11, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  pendingBadge: { alignSelf: "flex-start", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: C.amberSoft },
  pendingBadgeText: { color: C.amber, fontSize: 9, fontWeight: "800", letterSpacing: 0.5 },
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
  onlineDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.leaf },
  messageBubble: { maxWidth: "88%", padding: 12, borderRadius: 15, marginBottom: 9 },
  messageSupport: { alignSelf: "flex-start", backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderTopLeftRadius: 5 },
  messageCustomer: { alignSelf: "flex-end", backgroundColor: C.primary, borderTopRightRadius: 5 },
  messageText: { color: C.ink, fontSize: 12, lineHeight: 18 },
  messageTextCustomer: { color: "#FFFFFF" },
  messageTime: { color: C.subtle, fontSize: 9, marginTop: 6 },
  messageTimeCustomer: { color: "#D3E8DC", textAlign: "right" },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 13 },
  composerInput: { flex: 1, minHeight: 48, maxHeight: 110, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 14, paddingVertical: 11, color: C.ink, fontSize: 13 },
  sendButton: { width: 48, height: 48, borderRadius: 16, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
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
  weekDayChip: { flex: 1, height: 48, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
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
  opsSectionTab: { minHeight: 44, paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, justifyContent: "center" },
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
  opsEvidenceRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 11, borderTopWidth: 1, borderTopColor: C.line },
  opsPendingPill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: C.amberSoft, borderRadius: 10, marginTop: 10 },
  opsPendingText: { color: C.secondary, fontSize: 8, fontWeight: "900", letterSpacing: 0.4 },
  opsPendingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.amber },
  opsRuleRow: { flexDirection: "row", alignItems: "flex-start", gap: 9, paddingTop: 11 },
  opsRuleText: { flex: 1, color: C.secondary, fontSize: 10, lineHeight: 15 },
  opsListCard: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 14, padding: 12, marginBottom: 8 },
  opsDisclaimer: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, borderRadius: 13, backgroundColor: C.amberSoft, marginTop: 14 },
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
  safetyWarning: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 13, borderRadius: 14, backgroundColor: C.amberSoft, marginTop: 16 },
  safetyWarningText: { color: C.secondary, fontSize: 10, lineHeight: 16, flex: 1 },
  savedAddressPrimary: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, borderWidth: 1, borderColor: C.primary, borderRadius: 20, backgroundColor: C.primarySoft, marginBottom: 9 },
  savedAddressPrimaryIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  savedAddressPrimaryEyebrow: { color: C.primary, fontSize: 10, fontWeight: "800", letterSpacing: 0.7 },
  savedAddressPrimaryText: { color: C.ink, fontSize: 13, lineHeight: 18, fontWeight: "700", marginTop: 3 },
  savedAddressChange: { minWidth: 48, minHeight: 48, paddingHorizontal: 10, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  savedAddressChangeText: { color: C.primary, fontSize: 11, fontWeight: "800" },
  savedAddressChipActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  savedAddressTextActive: { color: C.primary, fontWeight: "800" },
  backendDependencyNote: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, borderRadius: 16, backgroundColor: C.amberSoft, borderWidth: 1, borderColor: C.line, marginVertical: 8 },
  backendDependencyText: { flex: 1, color: C.ink, fontSize: 11, lineHeight: 16 },
  offerInputRow: { minHeight: 68, flexDirection: "row", alignItems: "center", paddingHorizontal: 15, borderRadius: 19, borderWidth: 1.5, borderColor: C.primary, backgroundColor: C.surface, marginTop: 12 },
  offerCurrency: { color: C.ink, fontSize: 25, fontWeight: "800", marginRight: 8 },
  offerInput: { flex: 1, minWidth: 0, color: C.ink, fontSize: 25, fontWeight: "800", paddingVertical: 10 },
  offerInputSuffix: { color: C.secondary, fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  priceGuideText: { color: C.primary, fontSize: 12, fontWeight: "800", marginTop: 15 },
  priceGaugeTrack: { height: 10, borderRadius: 8, backgroundColor: C.amberSoft, marginTop: 10, overflow: "hidden" },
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
  priceOfferCard: { padding: 12, borderRadius: 16, backgroundColor: C.primarySoft, marginBottom: 10 },
  priceOfferAmount: { color: C.primary, fontSize: 22, fontWeight: "800", marginTop: 3 },
  negotiationLoading: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  counterOfferCard: { padding: 12, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 10, gap: 9 },
  counterOfferHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  counterExpiry: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderRadius: 999, backgroundColor: C.amberSoft },
  counterExpiryExpired: { backgroundColor: C.dangerSoft },
  counterExpiryText: { color: C.amber, fontSize: 10, fontWeight: "800" },
  counterExpiryTextExpired: { color: C.danger },
  counterComparisonRow: { flexDirection: "row", gap: 8 },
  counterComparisonCell: { flex: 1, padding: 10, borderRadius: 13, backgroundColor: C.surfaceMuted },
  counterSuggestedPrice: { padding: 10, borderRadius: 13, backgroundColor: C.surfaceMuted },
  counterComparisonLabel: { color: C.secondary, fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  counterComparisonValue: { color: C.primary, fontSize: 17, fontWeight: "800", marginTop: 4 },
  counterDifference: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  counterHelperReason: { color: C.secondary, fontSize: 12, lineHeight: 18, fontStyle: "italic" },
  counterOfferNotice: { flexDirection: "row", alignItems: "center", gap: 7, padding: 9, borderRadius: 12, backgroundColor: C.primarySoft },
  counterOfferNoticeText: { color: C.primaryDark, fontSize: 11, lineHeight: 16, flex: 1 },
  tabBar: { minHeight: 78, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 7, paddingHorizontal: 10, flexDirection: "row", justifyContent: "space-around", alignItems: "center", shadowColor: "#102E22", shadowOpacity: 0.035, shadowRadius: 10, shadowOffset: { width: 0, height: -2 }, elevation: 7 },
  tabItem: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 58, paddingVertical: 2 },
  tabActivePill: { minWidth: 64, minHeight: 54, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  tabActivePillSelected: { backgroundColor: C.primarySoft },
  tabIconWrap: { width: 34, height: 25, alignItems: "center", justifyContent: "center" },
  tabLabel: { color: C.subtle, fontSize: 11, fontWeight: "600", marginTop: 2 },
  tabLabelActive: { color: C.primary, fontWeight: "800" },

  helperWizardHero: { backgroundColor: C.primaryDark, borderRadius: 22, padding: 17, marginBottom: 14 },
  helperWizardHeroIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.accent, alignItems: "center", justifyContent: "center", marginBottom: 13 },
  helperWizardEyebrow: { color: C.accent, fontSize: 9, fontWeight: "900", letterSpacing: 1.3, marginBottom: 7 },
  helperWizardHeroTitle: { color: "#FFFFFF", fontSize: 24, lineHeight: 30, fontWeight: "800", letterSpacing: -0.6 },
  helperWizardHeroText: { color: "#E2EEE7", fontSize: 11, lineHeight: 17, marginTop: 7 },
  helperWizardProgressCard: { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 13, marginBottom: 12 },
  helperWizardProgressMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 9 },
  helperWizardProgressLabel: { color: C.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  helperWizardProgressName: { color: C.ink, fontSize: 11, fontWeight: "800" },
  helperWizardTrack: { height: 6, backgroundColor: C.surfaceMuted, borderRadius: 8, overflow: "hidden" },
  helperWizardFill: { height: "100%", backgroundColor: C.primary, borderRadius: 8 },
  helperWizardStepLabels: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  helperWizardStepLabelItem: { alignItems: "center", flex: 1, gap: 4 },
  helperWizardDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.line },
  helperWizardDotActive: { backgroundColor: C.primary },
  helperWizardStepLabel: { color: C.subtle, fontSize: 8 },
  helperWizardStepLabelActive: { color: C.primary, fontWeight: "800" },
  helperWizardSectionCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 17, padding: 14, marginTop: 8, marginBottom: 12 },
  helperWizardSectionTitle: { color: C.ink, fontSize: 13, fontWeight: "800", marginBottom: 9 },
  helperWizardPrivacy: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderRadius: 14, borderWidth: 1, borderColor: "#D6E8DC", backgroundColor: C.primarySoft, padding: 13, marginTop: 8, marginBottom: 12 },
  helperWizardPrivacyTitle: { color: C.primaryDark, fontSize: 12, fontWeight: "800", marginBottom: 3 },
  helperWizardPrivacyText: { color: C.secondary, fontSize: 10, lineHeight: 15 },
  helperWizardUploadCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 17, padding: 13, marginTop: 9, marginBottom: 4 },
  helperWizardUploadTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  helperWizardUploadIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  helperWizardDocStatus: { backgroundColor: C.surfaceMuted, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 9 },
  helperWizardDocStatusDone: { backgroundColor: C.primarySoft },
  helperWizardDocStatusText: { color: C.subtle, fontSize: 8, fontWeight: "900" },
  helperWizardDocStatusTextDone: { color: C.primary },
  helperWizardImagePreview: { flexDirection: "row", gap: 11, alignItems: "center", borderTopWidth: 1, borderTopColor: C.line, marginTop: 12, paddingTop: 12 },
  helperWizardPreviewImage: { width: 76, height: 66, borderRadius: 10, backgroundColor: C.surfaceMuted },
  helperWizardRemove: { color: C.danger, fontSize: 10, fontWeight: "800", marginTop: 6 },
  helperWizardOnFile: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 11 },
  helperWizardUploadActions: { flexDirection: "row", gap: 8, marginTop: 12 },
  helperWizardUploadButton: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.background },
  helperWizardUploadButtonText: { color: C.primary, fontSize: 10, fontWeight: "800" },
  helperWizardSelection: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.primarySoft, borderRadius: 11, padding: 10, marginTop: 12 },
  helperWizardReviewCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 17, padding: 14, marginTop: 9, marginBottom: 12 },
  helperWizardReviewHeading: { color: C.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.1, marginTop: 3, marginBottom: 6 },
  helperWizardReviewDivider: { height: 1, backgroundColor: C.line, marginVertical: 11 },
  helperWizardReviewRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 },
  helperWizardError: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 12, backgroundColor: "#FCEBE9", marginTop: 12 },
  helperWizardErrorText: { color: C.danger, fontSize: 11, lineHeight: 16, flex: 1 },
  helperWizardFooter: { flexDirection: "row", gap: 9, marginTop: 15 },

});

class StartupErrorBoundary extends React.Component<React.PropsWithChildren, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: backendErrorMessage(error, "Something went wrong. Close and reopen the app.") };
  }

  componentDidCatch(error: Error) {
    console.error("[Neighbourhood Help startup error]", error);
    Observe.reportError(error, { attributes: { "app.phase": "startup-render" } });
  }

  render() {
    if (this.state.message) {
      return (
        <View style={{ flex: 1, backgroundColor: C.background, justifyContent: "center", padding: 28 }}>
          <StatusBar barStyle="dark-content" />
          <View style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 22 }}>
            <Ionicons name="alert-circle-outline" size={30} color={C.primary} />
          </View>
          <Text style={{ color: C.ink, fontSize: 24, fontWeight: "800", marginBottom: 10 }}>Neighbourhood Help couldn't open</Text>
          <Text style={{ color: C.secondary, fontSize: 15, lineHeight: 22, marginBottom: 12 }}>The app encountered a startup error. Please take a screenshot of this message.</Text>
          <Text selectable style={{ color: C.danger, fontSize: 13, lineHeight: 19 }}>{this.state.message}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold, DMSans_800ExtraBold,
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
    } catch (e) { setError(backendErrorMessage(e, "This account cannot access the operations workspace.")); }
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
    catch (e) { setNotice(backendErrorMessage(e, "Service could not be saved.")); }
    finally { setBusy(false); }
  };
  const savePrice = async () => {
    const minor = amountToMinor(fixedPrice);
    if (!selectedService || minor === null || minor <= 0 || !/^[A-Z]{3}$/.test(priceCurrency.trim().toUpperCase())) { setNotice("Enter a positive price and a three-letter currency code. Do not enter an unapproved price."); return; }
    setBusy(true); setNotice("");
    try { await setAdminFixedPrice({ serviceId: selectedService.id, amountMinor: minor, currency: priceCurrency.trim().toUpperCase() }); await refresh(); setNotice("Fixed service price saved. The catalogue price is now active."); }
    catch (e) { setNotice(backendErrorMessage(e, "Price could not be saved.")); }
    finally { setBusy(false); }
  };
  const clearPrice = async () => {
    if (!selectedService) return;
    setBusy(true); setNotice("");
    try { await clearAdminFixedPrice(selectedService.id); await refresh(); setFixedPrice(""); setNotice("Fixed price removed. New requests for this service will not be charged until a new fixed price or approved quote exists."); }
    catch (e) { setNotice(backendErrorMessage(e, "Price could not be cleared.")); }
    finally { setBusy(false); }
  };
  const saveArea = async () => {
    if (areaName.trim().length < 2) { setNotice("Enter a neighbourhood name."); return; }
    setBusy(true); setNotice("");
    try { await saveAdminArea({ id: areaId, name: areaName.trim(), active: areaActive }); await refresh(); setAreaId(null); setAreaName(""); setAreaActive(true); setNotice("Service area saved."); }
    catch (e) { setNotice(backendErrorMessage(e, "Area could not be saved.")); }
    finally { setBusy(false); }
  };
  const saveSupportContact = async () => {
    const normalized = supportPhone.trim();
    if (normalized && !/^\+[1-9][0-9]{7,14}$/.test(normalized)) { setNotice("Use the official number in international format, for example +2348012345678."); return; }
    setBusy(true); setNotice("");
    try { await setAdminSupportPhone(normalized || null); await refresh(); setNotice(normalized ? "Official support number saved. Call Support buttons will use this number." : "Support phone cleared. In-app messaging remains available."); }
    catch (e) { setNotice(backendErrorMessage(e, "Support phone could not be saved.")); }
    finally { setBusy(false); }
  };
  const clearSupportPhone = async () => {
    setBusy(true); setNotice("");
    try {
      await setAdminSupportPhone(null);
      setSupportPhone("");
      await refresh();
      setNotice("Support phone cleared. In-app messaging remains available.");
    } catch (e) { setNotice(backendErrorMessage(e, "Could not clear the support number.")); }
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
    } catch (e) { setNotice(backendErrorMessage(e, "Estimate could not be sent.")); }
    finally { setBusy(false); }
  };
  const sendReply = async (caseId: string) => {
    const message = (replies[caseId] ?? "").trim(); if (!message) return;
    setBusy(true); setNotice("");
    try { await replyAdminSupportCase(caseId, message); setReplies((previous) => ({ ...previous, [caseId]: "" })); await refresh(); setNotice("Reply sent to the customer."); }
    catch (e) { setNotice(backendErrorMessage(e, "Reply could not be sent.")); }
    finally { setBusy(false); }
  };
  const closeCase = async (caseId: string) => {
    setBusy(true); setNotice("");
    try { await closeAdminSupportCase(caseId, true); await refresh(); setNotice("Support case marked resolved."); }
    catch (e) { setNotice(backendErrorMessage(e, "Support case could not be closed.")); }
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
