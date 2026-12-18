import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo, Alert, Animated, BackHandler, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet,
  Switch, Text as NativeText, TextInput as NativeTextInput, View
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { palette as C } from "./theme";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import MapView, { Marker } from "react-native-maps";
import { SERVICES, SERVICE_AREAS } from "./model";
import type { HelperApplicationDraft } from "./model";
export type { HelperApplicationDraft } from "./model";

export interface CustomerEntryProfile {
  name: string;
  email: string;
  phone: string;
  area: string;
  address: string;
  howHeardAboutUs: string;
  accountType: "customer" | "helper";
  latitude: number;
  longitude: number;
}
interface Props {
  hasApplication?: HelperApplicationDraft | null;
  localCustomerEmail?: string | null;
  onCustomerAccess: (profile: CustomerEntryProfile, password: string, intent: "login" | "signup") => Promise<{ verificationRequired: boolean }>;
  onGoogleAccess: () => Promise<void>;
  onRequestPasswordReset: (email: string) => Promise<void>;
  onExploreDemo: () => void;
  onOperationsPreview: () => void;
  onHelperDemo: () => void;
  onHelperApplication: (application: HelperApplicationDraft, ninNumber: string) => Promise<string>;
}
type Route = "welcome" | "login" | "signup" | "forgot" | "forgot-sent" | "verification-pending" | "onboarding" | "helper-application" | "helper-review";


function PrimaryButton({ label, onPress, secondary = false, icon, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; icon?: keyof typeof Ionicons.glyphMap; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [s.action, secondary && s.actionSecondary, disabled && { opacity: 0.55 }, pressed && !disabled && s.pressed]}>
    {icon ? <Ionicons name={icon} size={18} color={secondary ? C.primary : "#FFFFFF"} /> : null}
    <Text style={[s.actionText, secondary && s.actionTextSecondary]}>{label}</Text>
  </Pressable>;
}
function BackBar({ onBack, label = "Back" }: { onBack: () => void; label?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onBack} style={s.backBar}><Ionicons name="chevron-back" size={20} color={C.ink} /><Text style={s.backLabel}>{label}</Text></Pressable>;
}
function Field({ label, value, onChangeText, placeholder, keyboardType, secureTextEntry, autoCapitalize = "sentences" }: {
  label: string; value: string; onChangeText: (value: string) => void; placeholder: string;
  keyboardType?: "default" | "email-address" | "phone-pad"; secureTextEntry?: boolean;
  autoCapitalize?: "none" | "sentences" | "words";
}) {
  return <View style={s.fieldWrap}><Text style={s.fieldLabel}>{label}</Text><TextInput
    accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={C.subtle}
    keyboardType={keyboardType ?? "default"} secureTextEntry={secureTextEntry} autoCapitalize={autoCapitalize}
    autoCorrect={false} style={s.field} /></View>;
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

function normalizeNigeriaPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("234")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(0, 10);
}
function isValidNigeriaPhone(value: string): boolean { return /^[789]\d{9}$/.test(value); }
function nigeriaPhoneE164(value: string): string { return "+234" + value; }
function NigeriaPhoneField({ value, onChangeText, label = "Phone number" }: { value: string; onChangeText: (value: string) => void; label?: string }) {
  return <View style={s.fieldWrap}>
    <Text style={s.fieldLabel}>{label}</Text>
    <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: "#FFFFFF", paddingLeft: 14, minHeight: 54 }}>
      <Text accessibilityLabel="Country code Nigeria +234" style={{ color: C.ink, fontSize: 16, fontWeight: "700", paddingRight: 12, borderRightWidth: 1, borderRightColor: C.line }}>+234</Text>
      <TextInput accessibilityLabel="Nigerian phone number without leading zero" value={value} onChangeText={(text) => onChangeText(normalizeNigeriaPhoneInput(text))} placeholder="8012345678" placeholderTextColor={C.subtle} keyboardType="phone-pad" autoCorrect={false} maxLength={10} style={{ flex: 1, color: C.ink, fontSize: 16, paddingHorizontal: 13, paddingVertical: 14 }} />
    </View>
    <Text style={{ color: C.secondary, fontSize: 12, marginTop: 6 }}>Enter the 10 digits after +234. Do not include the first 0.</Text>
  </View>;
}

function Progress({ step, total }: { step: number; total: number }) {
  return <View style={s.progressTrack}><View style={[s.progressFill, { width: ((step + 1) / total * 100) + "%" }]} /></View>;
}
function Logo() {
  return <View style={s.logoRow}><View style={s.logoMark}><Ionicons name="home" size={25} color="#FFFFFF" /></View><View><Text style={s.brand}>neighbourhood</Text><Text style={s.brandSub}>HELP</Text></View></View>;
}

function ImageCaptureCard({ title, detail, uri, onCamera, onLibrary, onRemove }: {
  title: string; detail: string; uri?: string; onCamera: () => void; onLibrary: () => void; onRemove: () => void;
}) {
  return <View style={s.captureCard}>
    <View style={s.captureCardHeading}>
      <View style={s.captureIcon}><Ionicons name="camera-outline" size={19} color={C.primary} /></View>
      <View style={{ flex: 1 }}><Text style={s.captureTitle}>{title}</Text><Text style={s.captureDetail}>{detail}</Text></View>
      <View style={[s.captureState, uri ? s.captureStateDone : null]}><Text style={[s.captureStateText, uri ? s.captureStateTextDone : null]}>{uri ? "ADDED" : "OPTIONAL"}</Text></View>
    </View>
    {uri ? <View style={s.capturePreviewWrap}><Image source={{ uri }} style={s.capturePreview} /><View style={{ flex: 1 }}><Text style={s.capturePreviewTitle}>Image selected</Text><Text style={s.captureDetail}>Kept as a local preview reference.</Text><Pressable accessibilityRole="button" accessibilityLabel={"Remove " + title} onPress={onRemove} style={s.removeImage}><Text style={s.removeImageText}>Remove image</Text></Pressable></View></View> : null}
    <View style={s.captureActions}>
      <Pressable accessibilityRole="button" accessibilityLabel={"Take " + title} onPress={onCamera} style={s.captureAction}><Ionicons name="camera-outline" size={16} color={C.primary} /><Text style={s.captureActionText}>Take photo</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={"Choose " + title + " from photos"} onPress={onLibrary} style={s.captureAction}><Ionicons name="images-outline" size={16} color={C.primary} /><Text style={s.captureActionText}>Choose image</Text></Pressable>
    </View>
  </View>;
}

function EvidenceRow({ title, uri }: { title: string; uri?: string }) {
  return <View style={s.evidenceRow}>
    <View style={s.evidenceThumb}>{uri ? <Image source={{ uri }} style={s.evidenceImage} /> : <Ionicons name="image-outline" size={18} color={C.subtle} />}</View>
    <View style={{ flex: 1 }}><Text style={s.evidenceTitle}>{title}</Text><Text style={s.evidenceStatus}>{uri ? "Image selected in this device preview" : "Not added yet"}</Text></View>
    <Ionicons name={uri ? "checkmark-circle" : "ellipse-outline"} size={18} color={uri ? C.primary : C.subtle} />
  </View>;
}

function EvidenceStatusRow({ title, uri, evidence }: { title: string; uri?: string; evidence?: { scan_state: string; review_state: string } }) {
  const rejected = evidence?.scan_state === "rejected" || evidence?.review_state === "rejected";
  const accepted = evidence?.scan_state === "clean" && evidence?.review_state === "accepted";
  const clean = evidence?.scan_state === "clean";
  const detail = rejected ? "Rejected · replacement required"
    : accepted ? "Security scan cleared · accepted by reviewer"
    : clean ? "Security scan cleared · waiting for reviewer"
    : evidence ? "Uploaded privately · quarantined for malware scanning"
    : uri ? "Selected on this device · not uploaded yet" : "Required · not uploaded";
  const icon = rejected ? "alert-circle-outline" : accepted ? "shield-checkmark" : evidence ? "time-outline" : uri ? "image-outline" : "ellipse-outline";
  return <View style={s.evidenceRow}>
    <View style={s.evidenceThumb}><Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={18} color={accepted ? C.primary : rejected ? C.danger : C.subtle} /></View>
    <View style={{ flex: 1 }}><Text style={s.evidenceTitle}>{title}</Text><Text style={s.evidenceStatus}>{detail}</Text></View>
  </View>;
}

const AnimatedKeyboardAvoidingView = Animated.createAnimatedComponent(KeyboardAvoidingView);

export function EntryFlow({ hasApplication, localCustomerEmail, onCustomerAccess, onGoogleAccess, onRequestPasswordReset, onExploreDemo, onHelperDemo, onHelperApplication }: Props) {
  const [route, setRoute] = useState<Route>("login");
  const [reduceMotion, setReduceMotion] = useState(false);
  const routeOpacity = useRef(new Animated.Value(1)).current;
  const routeTranslate = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => { if (mounted) setReduceMotion(enabled); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      routeOpacity.setValue(1);
      routeTranslate.setValue(0);
      return;
    }
    routeOpacity.setValue(0);
    routeTranslate.setValue(7);
    const animation = Animated.parallel([
      Animated.timing(routeOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.timing(routeTranslate, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [route, routeOpacity, routeTranslate, reduceMotion]);
  const routeMotionStyle = { opacity: routeOpacity, transform: [{ translateY: routeTranslate }] };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [area, setArea] = useState("");
  const [address, setAddress] = useState("");
  const [howHeardAboutUs, setHowHeardAboutUs] = useState("");
  const [selectedAccountType, setSelectedAccountType] = useState<"customer" | "helper">("customer");
  const [locationPoint, setLocationPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState<"idle" | "loading" | "granted" | "denied" | "error">("idle");
  const [signupStep, setSignupStep] = useState(0);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [helperStep, setHelperStep] = useState(0);


  const [selectedServices, setSelectedServices] = useState<string[]>(["waste", "water"]);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [helperLocationSearch, setHelperLocationSearch] = useState("");
  const [helperLocationLoading, setHelperLocationLoading] = useState(false);
  const [helperLocationAddress, setHelperLocationAddress] = useState("");
  const [helperLocationMessage, setHelperLocationMessage] = useState("");
  const [helperAvailable, setHelperAvailable] = useState(true);
  const [verificationConsent, setVerificationConsent] = useState(false);
  const [ninNumber, setNinNumber] = useState("");
  const [profilePhotoUri, setProfilePhotoUri] = useState<string | undefined>();
  const [identityDocumentFrontUri, setIdentityDocumentFrontUri] = useState<string | undefined>();
  const [identityDocumentBackUri, setIdentityDocumentBackUri] = useState<string | undefined>();
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const authSubmitLock = useRef(false);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      switch (route) {
        case "login":
          Alert.alert(
            "Exit Neighbourhood Help?",
            "Do you want to close the app?",
            [
              { text: "Stay", style: "cancel" },
              { text: "Exit", style: "destructive", onPress: () => BackHandler.exitApp() },
            ],
          );
          return true;
        case "onboarding":
          if (onboardingStep > 0) setOnboardingStep((step) => step - 1);
          else setRoute("signup");
          return true;
        case "helper-application":
          if (helperStep > 0) setHelperStep((step) => step - 1);
          else setRoute("login");
          return true;
        case "forgot-sent":
        case "verification-pending":
        case "helper-review":
        case "forgot":
        case "signup":
          if (signupStep > 0) setSignupStep(0); else setRoute("login");
          return true;
        case "welcome":
          setRoute("login");
          return true;
        default:
          return false;
      }
    });

    return () => subscription.remove();
  }, [route, signupStep, onboardingStep, helperStep]);


  const captureCustomerLocation = async () => {
    setLocationStatus("loading");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setLocationStatus("denied");
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setLocationPoint(point);
      let areaLabel = "Current location";
      let addressLabel = "Current location";
      try {
        const places = await Location.reverseGeocodeAsync(point);
        const place = places[0];
        if (place) {
          const neighbourhood = place.district || place.subregion || place.name || place.city || place.region || "Current location";
          const city = place.city || place.region || "";
          areaLabel = city && city.toLowerCase() !== neighbourhood.toLowerCase() ? neighbourhood + ", " + city : neighbourhood;
          addressLabel = [place.name, place.street, place.district, place.city, place.region]
            .filter((value, index, values): value is string => Boolean(value) && values.indexOf(value) === index)
            .join(", ") || areaLabel;
        }
      } catch { /* Coordinates remain valid when reverse geocoding is unavailable. */ }
      setArea(areaLabel);
      setAddress(addressLabel);
      setLocationStatus("granted");
    } catch {
      setLocationStatus("error");
    }
  };

  useEffect(() => {
    if (route === "onboarding" && onboardingStep === 0 && locationStatus === "idle") {
      void captureCustomerLocation();
    }
  }, [route, signupStep, onboardingStep, locationStatus]);

  const toCustomer = async (intent: "login" | "signup") => {
    if (authSubmitLock.current) return;
    authSubmitLock.current = true;
    setAuthSubmitting(true);
    try {
      const profile = {
        name: name.trim() || email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) || "Neighbour",
        email: email.trim().toLowerCase(), phone: nigeriaPhoneE164(phone), area, address: address.trim(),
        howHeardAboutUs: howHeardAboutUs || "Not specified", accountType: selectedAccountType, latitude: locationPoint?.latitude ?? 0, longitude: locationPoint?.longitude ?? 0
      };
      const result = await onCustomerAccess(profile, password, intent);
      if (result.verificationRequired) {
        setPendingEmail(profile.email);
        setRoute("verification-pending");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please check your details and try again.";
      Alert.alert(intent === "signup" ? "Account could not be created" : "Sign-in failed", message);
    } finally {
      authSubmitLock.current = false;
      setAuthSubmitting(false);
    }
  };
  const startSignup = (initialPhone = "") => {
    setSelectedAccountType("customer");
    setName(""); setEmail(""); setPhone(initialPhone); setPassword("");
    setHowHeardAboutUs(""); setArea(""); setAddress(""); setLocationPoint(null); setLocationStatus("idle");
    setSignupStep(0); setOnboardingStep(0); setShowPassword(false); setRoute("signup");
  };
  const startHelperSignup = () => { startSignup(); setSelectedAccountType("helper"); };
  const continueWithPhone = () => {
    if (!isValidNigeriaPhone(phone)) {
      Alert.alert("Check your number", "Enter your 10-digit Nigerian phone number after +234.");
      return;
    }
    startSignup(phone);
  };
  const submitEmailLogin = () => {
    if (!email.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !password.trim()) {
      Alert.alert("Check your details", "Enter a valid email address and password to continue."); return;
    }
    void toCustomer("login");
  };
  const submitGoogleAccess = async () => {
    if (authSubmitLock.current) return;
    authSubmitLock.current = true;
    setAuthSubmitting(true);
    try {
      await onGoogleAccess();
    } catch (error) {
      Alert.alert("Google sign-in failed", error instanceof Error ? error.message : "Please try again or use email sign-in.");
    } finally {
      authSubmitLock.current = false;
      setAuthSubmitting(false);
    }
  };
  const submitSignup = () => {
    if (signupStep === 0) {
      if (!name.trim() || !isValidNigeriaPhone(phone)) {
        Alert.alert("A couple of details first", "Add your full name and a valid Nigerian phone number to continue."); return;
      }
      setSignupStep(1);
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || password.length < 10) {
      Alert.alert("Finish setting up your account", "Enter a valid email address and choose a password with at least 10 characters."); return;
    }
    if (selectedAccountType === "helper") { void toCustomer("signup"); return; }
    setOnboardingStep(0); setRoute("onboarding");
  };
  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };
  const chooseApplicationImage = async (
    field: "profile" | "front" | "back",
    source: "camera" | "library"
  ) => {
    try {
      const permission = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Permission needed", source === "camera"
          ? "Allow camera access to take this photo, or choose an existing image instead."
          : "Allow photo access to choose an image from your library.");
        return;
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"], allowsEditing: false, quality: 0.85,
      };
      const result = source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const uri = result.assets[0].uri;
      if (field === "profile") setProfilePhotoUri(uri);
      else if (field === "front") setIdentityDocumentFrontUri(uri);
      else setIdentityDocumentBackUri(uri);
    } catch {
      Alert.alert("Couldn't open images", "Check your device permissions and try again.");
    }
  };
  const addHelperCoverageLocation = async () => {
    const query = helperLocationSearch.trim();
    if (!query) { Alert.alert("Enter a location", "Search for a street, neighbourhood or city you can cover."); return; }
    setHelperLocationLoading(true); setHelperLocationMessage("");
    try {
      const lookupQuery = /\bnigeria\b/i.test(query) ? query : `${query}, Nigeria`;
      const matches = await Location.geocodeAsync(lookupQuery);
      if (!matches.length) { setHelperLocationMessage("We couldn't find that place. Try a nearby street or neighbourhood name."); return; }
      const point = { latitude: matches[0].latitude, longitude: matches[0].longitude };
      const places = await Location.reverseGeocodeAsync(point).catch(() => []);
      const place = places[0];
      const city = place?.city || place?.subregion || place?.region || "";
      const neighbourhood = place?.district || place?.subregion || place?.name || city || query;
      const areaLabel = [neighbourhood, city].filter((value, index, values) => Boolean(value) && values.indexOf(value) === index).join(", ") || query;
      const fullAddress = [place?.name, place?.street, place?.district, place?.subregion, place?.city, place?.region, place?.country]
        .filter((value, index, values): value is string => Boolean(value) && values.indexOf(value) === index).join(", ") || query;
      setSelectedAreas((previous) => previous.includes(areaLabel) ? previous : [...previous, areaLabel]);
      setHelperLocationAddress(fullAddress);
      setHelperLocationMessage("Location found and added to your work coverage.");
      setHelperLocationSearch("");
    } catch {
      setHelperLocationMessage("Location search is unavailable right now. Check your connection and try again.");
    } finally { setHelperLocationLoading(false); }
  };

  const submitHelperApplication = async () => {
    if (authSubmitting) return;
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !isValidNigeriaPhone(phone)) {
      Alert.alert("Complete your details", "Add your full name, valid email and primary Nigerian phone number first."); return;
    }
    if (!isValidNigeriaPhone(whatsappPhone)) {
      Alert.alert("Add your WhatsApp number", "Enter the 10 digits for a WhatsApp number we can use to contact you.");
      return;
    }
    if (!/^\d{11}$/.test(ninNumber)) {
      Alert.alert("Check your NIN", "Enter the 11 digits of your National Identification Number."); return;
    }
    if (!selectedServices.length || !selectedAreas.length) {
      Alert.alert("Choose your coverage", "Select at least one service and one area."); return;
    }
    if (!verificationConsent) {
      Alert.alert("Review consent needed", "Confirm that Neighbourhood Help may manually review your NIN and contact you by phone or WhatsApp."); return;
    }
    const application: HelperApplicationDraft = {
      fullName: name.trim(),
      email: email.trim().toLowerCase(),
      phone: nigeriaPhoneE164(phone),
      whatsappPhone: nigeriaPhoneE164(whatsappPhone),
      services: selectedServices,
      areas: selectedAreas,
      available: helperAvailable,
      verificationConsent: true,
      status: "pending",
      submittedAt: new Date().toISOString(),
    };
    try {
      setAuthSubmitting(true);
      const applicationId = await onHelperApplication(application, ninNumber);
      setNinNumber("");
      setRoute("helper-review");
      Alert.alert(
        "Application received",
        "Your reference is " + applicationId + ". Our team will manually review your NIN and contact details within 24 hours. We may call or message you on WhatsApp."
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please sign in with a verified customer account before applying.";
      const needsAccount = message.toLowerCase().includes("sign in or create a customer account");
      Alert.alert(
        needsAccount ? "Sign in before applying" : "Application not submitted",
        needsAccount ? "Your application has not been submitted. Return to sign in or create a customer account, then open Your account → Become a helper." : message,
        needsAccount ? [{ text: "Stay here", style: "cancel" }, { text: "Back to sign in", onPress: () => setRoute("login") }] : [{ text: "OK" }]
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  if (route === "welcome") return <Animated.ScrollView style={[s.screen, routeMotionStyle]} contentContainerStyle={s.welcomeContent} showsVerticalScrollIndicator={false}>
    <View style={s.welcomeHead}><Logo /></View>
    <View style={s.welcomeHero}>
      <Text style={s.welcomeEyebrow}>TRUSTED HELP, CLOSE TO HOME</Text>
      <Text style={s.welcomeTitle}>Trusted help for everyday life, close to home.</Text>
      <Text style={s.welcomeDescription}>Gas, laundry, cleaning and repairs. Get matched with approved helpers nearby. You only pay after the work is complete and you confirm it.</Text>
    </View>
    <View style={s.welcomeTrustChips}>
      <View style={s.welcomeTrustChip}><Ionicons name="shield-checkmark" size={14} color={C.primary} /><Text style={s.welcomeTrustText}>Verified helpers</Text></View>
      <View style={s.welcomeTrustChip}><Ionicons name="wallet-outline" size={14} color={C.primary} /><Text style={s.welcomeTrustText}>No upfront payment</Text></View>
      <View style={s.welcomeTrustChip}><Ionicons name="navigate-outline" size={14} color={C.primary} /><Text style={s.welcomeTrustText}>Live tracking</Text></View>
    </View>
    <PrimaryButton label="Continue with phone number" icon="call-outline" onPress={startSignup} />
    <PrimaryButton label={authSubmitting ? "Connecting to Google…" : "Continue with Google"} secondary icon="logo-google" disabled={authSubmitting} onPress={() => { void submitGoogleAccess(); }} />
    <View style={s.authSwitch}><Text style={s.authSwitchText}>Already have an account?</Text><Pressable accessibilityRole="button" onPress={() => setRoute("login")}><Text style={s.authSwitchAction}>Log in</Text></Pressable></View>
    <Pressable accessibilityRole="button" onPress={startHelperSignup} style={s.helperLink}><Ionicons name="briefcase-outline" size={17} color={C.primary} /><Text style={s.helperLinkText}>Want to earn? Join as a helper</Text><Ionicons name="chevron-forward" size={16} color={C.primary} /></Pressable>
    {hasApplication ? <Pressable accessibilityRole="button" onPress={() => setRoute("helper-review")} style={s.reviewLink}><Text style={s.reviewLinkText}>Check my helper application status</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable> : null}
    <Pressable accessibilityRole="button" onPress={onExploreDemo} style={s.demoLink}><Text style={s.demoLinkText}>Explore app preview</Text></Pressable>
    <Text style={s.bottomNote}>Phone-first account setup is shown here. Google sign-in requires the Google provider credentials to be configured; account creation currently uses email confirmation.</Text>
  </Animated.ScrollView>;
  if (route === "login") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.formPage}>
    <View style={s.authTopRow}><Logo /><View style={s.secureTag}><Ionicons name="shield-checkmark" size={13} color={C.primary} /><Text style={s.secureTagText}>PRIVATE & SECURE</Text></View></View>
    <View style={s.authHeroCard}>
      <Text style={s.authHeroEyebrow}>GOOD HELP, CLOSE TO HOME</Text>
      <Text style={s.authHeroTitle}>Your neighbourhood, working better.</Text>
      <Text style={s.authHeroBody}>Find dependable local help, or offer your skills to people nearby.</Text>
      <View style={s.authHeroMetaRow}>
        <View style={s.authHeroMeta}><Ionicons name="shield-checkmark-outline" size={14} color={C.accent} /><Text style={s.authHeroMetaText}>Reviewed helpers</Text></View>
        <View style={s.authHeroMeta}><Ionicons name="location-outline" size={14} color={C.accent} /><Text style={s.authHeroMetaText}>Nearby support</Text></View>
      </View>
      <View style={s.authHeroOrb} /><View style={s.authHeroOrbSmall} />
    </View>
    <Text style={s.authSectionEyebrow}>YOUR ACCOUNT</Text>
    <Text style={[s.formTitle, { marginTop: 4 }]}>Welcome back</Text>
    <Text style={s.formDescription}>Sign in to continue where you left off.</Text>
    <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
    <View><Field label="Password" value={password} onChangeText={setPassword} placeholder="Enter your password" secureTextEntry={!showPassword} autoCapitalize="none" /><Pressable accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} onPress={() => setShowPassword(!showPassword)} style={s.passwordEye}><Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={18} color={C.secondary} /></Pressable></View>
    <Pressable accessibilityRole="button" onPress={() => { setRoute("forgot"); setPassword(""); }} style={s.forgotLink}><Text style={s.forgotText}>Forgot password?</Text></Pressable>
    <PrimaryButton label={authSubmitting ? "Signing in…" : "Sign in"} icon="arrow-forward" disabled={authSubmitting} onPress={submitEmailLogin} />
    <View style={s.phoneOrDivider}><View style={s.phoneDividerLine} /><Text style={s.phoneOrText}>OR CONTINUE WITH</Text><View style={s.phoneDividerLine} /></View>
    <Pressable accessibilityRole="button" disabled={authSubmitting} onPress={submitGoogleAccess} style={({ pressed }) => [s.phoneSocialButton, authSubmitting && { opacity: 0.55 }, pressed && !authSubmitting && s.pressed]}><Ionicons name="logo-google" size={21} color="#4285F4" /><Text style={s.phoneSocialText}>{authSubmitting ? "Connecting to Google…" : "Continue with Google"}</Text></Pressable>
    <View style={s.authSwitch}><Text style={s.authSwitchText}>New to Neighbourhood Help?</Text><Pressable accessibilityRole="button" onPress={() => startSignup()}><Text style={s.authSwitchAction}>Create account</Text></Pressable></View>
    <Pressable accessibilityRole="button" onPress={startHelperSignup} style={({ pressed }) => [s.helperJoinCard, pressed && s.pressed]}><View style={s.helperJoinIcon}><Ionicons name="briefcase-outline" size={20} color={C.primary} /></View><View style={{ flex: 1 }}><Text style={s.helperJoinTitle}>Want to earn in your area?</Text><Text style={s.helperJoinDetail}>Apply to become a Neighbourhood Help provider.</Text></View><Ionicons name="arrow-forward-circle" size={22} color={C.primary} /></Pressable>
    {hasApplication ? <Pressable accessibilityRole="button" onPress={() => setRoute("helper-review")} style={s.reviewLink}><Text style={s.reviewLinkText}>Check my helper application status</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable> : null}
    <Text style={s.bottomNote}>By signing in, you can manage requests, updates and your account in one place.</Text>
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "signup") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.formPage}>
    <BackBar onBack={() => signupStep === 0 ? setRoute("login") : setSignupStep(0)} label="Back" />
    <Text style={s.stepEyebrow}>CREATE YOUR ACCOUNT · STEP {signupStep + 1} OF 2</Text><Progress step={signupStep} total={2} />
    {signupStep === 0 ? <>
      <Text style={s.formTitle}>How will you use the app?</Text>
      <Text style={s.formDescription}>Choose the option that fits you. You can use one account to request help and manage your profile.</Text>
      <View style={s.accountTypeStack}>
        {([{ value: "customer", title: "I need help nearby", detail: "Request laundry, cleaning, errands and other everyday services.", icon: "home-outline" }, { value: "helper", title: "I want to offer help", detail: "Share your skills, serve nearby households and earn from local jobs.", icon: "briefcase-outline" }] as const).map((option) => {
          const selected = selectedAccountType === option.value;
          return <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setSelectedAccountType(option.value)} style={[s.accountTypeCard, selected && s.accountTypeCardActive]}>
            <View style={[s.accountTypeIcon, selected && s.accountTypeIconActive]}><Ionicons name={option.icon} size={21} color={selected ? "#FFFFFF" : C.primary} /></View>
            <View style={{ flex: 1 }}><Text style={[s.accountTypeTitle, selected && s.accountTypeTitleActive]}>{option.title}</Text><Text style={[s.accountTypeDetail, selected && s.accountTypeDetailActive]}>{option.detail}</Text></View>
            <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={21} color={selected ? C.primary : C.subtle} />
          </Pressable>;
        })}
      </View>
      <View style={s.formSectionCard}><Text style={s.formSectionTitle}>A little about you</Text><Text style={s.formSectionDetail}>Use the name people can recognise when arranging a service.</Text>
        <Field label="Full name" value={name} onChangeText={setName} placeholder="Your full name" autoCapitalize="words" />
        <NigeriaPhoneField label="Mobile number" value={phone} onChangeText={setPhone} />
        <Text style={s.inlineHint}><Ionicons name="checkmark-circle" size={14} color={C.primary} /> Nigeria country code +234 is added for you.</Text>
      </View>
    </> : <>
      <Text style={s.formTitle}>Secure your account.</Text>
      <Text style={s.formDescription}>Your email helps you sign in and receive important account updates.</Text>
      <View style={s.formSectionCard}><Text style={s.formSectionTitle}>Sign-in details</Text>
        <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
        <Field label="Create a password" value={password} onChangeText={setPassword} placeholder="At least 10 characters" secureTextEntry={!showPassword} autoCapitalize="none" />
        <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} onPress={() => setShowPassword(!showPassword)} style={s.passwordToggle}><Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={16} color={C.secondary} /><Text style={s.passwordToggleText}>{showPassword ? "Hide password" : "Show password"}</Text></Pressable>
      </View>
      <View style={s.demoNote}><Ionicons name="mail-outline" size={17} color={C.primary} /><Text style={s.demoNoteText}>We'll send a confirmation link to your email. Open it on this phone to activate your account.</Text></View>
    </>}
    <PrimaryButton label={signupStep === 0 ? "Continue" : selectedAccountType === "helper" ? "Create helper account" : "Continue to location"} icon="arrow-forward" disabled={authSubmitting} onPress={submitSignup} />
    <View style={s.authSwitch}><Text style={s.authSwitchText}>Already have an account?</Text><Pressable accessibilityRole="button" onPress={() => setRoute("login")}><Text style={s.authSwitchAction}>Sign in</Text></Pressable></View>
    <Text style={s.legalNote}>Your details are used to secure your account and coordinate local services. You can update your profile later.</Text>
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "forgot") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => setRoute("login")} /><View style={s.largeIcon}><Ionicons name="lock-closed-outline" size={27} color={C.primary} /></View>
    <Text style={s.formTitle}>Reset your password.</Text><Text style={s.formDescription}>Enter the email address associated with your account.</Text>
    <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
    <PrimaryButton label={resetSubmitting ? "Sending reset link…" : "Send reset link"} icon="arrow-forward" disabled={resetSubmitting} onPress={() => { void (async () => {
      const address = email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(address)) { Alert.alert("Enter a valid email", "Check the email address and try again."); return; }
      setResetSubmitting(true);
      try { await onRequestPasswordReset(address); setRoute("forgot-sent"); }
      catch (error) { Alert.alert("Reset link not sent", error instanceof Error ? error.message : "Check your connection and try again."); }
      finally { setResetSubmitting(false); }
    })(); }} />
    <Text style={s.demoNoteText}>We’ll send a secure link to the email address if it belongs to an account. Open it on this phone to choose a new password.</Text>
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "forgot-sent") return <Animated.View style={[s.centerPage, routeMotionStyle]}><View style={s.successIcon}><Ionicons name="mail-open-outline" size={30} color={C.primary} /></View><Text style={s.formTitle}>Check your inbox.</Text><Text style={s.formDescription}>If the address is registered, a secure password-reset link has been sent. Open it on this phone, follow the link and choose a new password. Check your Spam folder too.</Text><PrimaryButton label="Back to sign in" onPress={() => setRoute("login")} /></Animated.View>;
  if (route === "verification-pending") return <Animated.View style={[s.centerPage, routeMotionStyle]}><View style={s.successIcon}><Ionicons name="mail-open-outline" size={30} color={C.primary} /></View><Text style={s.formTitle}>Confirm your email.</Text><Text style={s.formDescription}>We requested a confirmation link for {pendingEmail}. Open it on this phone, then sign in. {selectedAccountType === "helper" ? "Your account will take you straight to helper setup." : "You can continue setting up your customer account after signing in."}</Text><PrimaryButton label="Back to sign in" onPress={() => { setRoute("login"); setPassword(""); }} /></Animated.View>;

  if (route === "onboarding") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.formPage}>
    <BackBar onBack={() => onboardingStep === 0 ? setRoute("signup") : setOnboardingStep(0)} label="Back" />
    <Text style={s.stepEyebrow}>CUSTOMER SETUP · STEP {onboardingStep + 1} OF 2</Text><Progress step={onboardingStep} total={2} />
    {onboardingStep === 0 ? <>
      <View style={s.customerSetupHero}>
        <View style={s.customerSetupIcon}><Ionicons name="location" size={23} color={C.primaryDark} /></View>
        <Text style={s.customerSetupEyebrow}>LET'S START CLOSE TO HOME</Text>
        <Text style={s.customerSetupTitle}>Where should we find help for you?</Text>
        <Text style={s.customerSetupBody}>We'll use your phone's location to match you with available helpers around your neighbourhood.</Text>
        <View style={s.customerSetupSteps}>
          <View style={s.customerSetupStep}><Ionicons name="locate-outline" size={16} color={C.accent} /><Text style={s.customerSetupStepText}>Allow location</Text></View>
          <View style={s.customerSetupStep}><Ionicons name="people-outline" size={16} color={C.accent} /><Text style={s.customerSetupStepText}>Find nearby helpers</Text></View>
        </View>
      </View>
      <Text style={s.fieldLabel}>YOUR CURRENT LOCATION</Text>
      <View style={s.locationStatusCard}>
        <View style={[s.locationStatusIcon, locationStatus === "granted" && s.locationStatusIconDone]}>
          <Ionicons name={locationStatus === "granted" ? "checkmark-circle" : locationStatus === "loading" ? "locate" : "navigate-circle-outline"} size={23} color={locationStatus === "granted" ? C.primary : C.secondary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.locationStatusTitle}>{locationStatus === "granted" ? area : locationStatus === "loading" ? "Finding your location…" : "Location access is needed"}</Text>
          <Text style={s.locationStatusDetail}>{locationStatus === "granted" ? address : locationStatus === "denied" ? "Location permission is off. Allow it in your phone settings, then try again." : locationStatus === "error" ? "We couldn't get a GPS fix. Turn on Location and try again." : "When your phone asks, choose 'Allow while using the app'."}</Text>
        </View>
        {locationStatus === "granted" ? <Ionicons name="checkmark-circle" size={20} color={C.primary} /> : null}
      </View>
      {locationPoint ? <View style={s.onboardingMapWrap}>
        <MapView accessibilityLabel="Map showing your detected current location" style={s.onboardingMap} region={{ latitude: locationPoint.latitude, longitude: locationPoint.longitude, latitudeDelta: 0.006, longitudeDelta: 0.006 }} scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}>
          <Marker coordinate={locationPoint} title="Your current location" description={area} pinColor={C.primary} />
        </MapView>
        <View style={s.onboardingMapCaption}><Ionicons name="checkmark-circle" size={15} color={C.primary} /><Text style={s.onboardingMapCaptionText}>{area || "Current GPS location"}</Text></View>
      </View> : null}
      {locationStatus !== "granted" ? <PrimaryButton label={locationStatus === "loading" ? "Finding your location…" : "Use my current location"} icon="locate-outline" disabled={locationStatus === "loading"} onPress={() => { void captureCustomerLocation(); }} /> : null}
      {locationStatus === "denied" || locationStatus === "error" ? <PrimaryButton label="Open phone location settings" secondary icon="settings-outline" onPress={() => { void Linking.openSettings().catch(() => Alert.alert("Settings unavailable", "Open your phone Settings, choose Apps → Neighbourhood Help → Permissions → Location, and allow access while using the app.")); }} /> : null}
      <View style={s.locationPrivacyNote}><Ionicons name="shield-checkmark-outline" size={16} color={C.primary} /><Text style={s.locationPrivacyText}>Your location helps us find nearby providers. It is not displayed as a public profile address.</Text></View>
    </> : null}
    {onboardingStep === 1 ? <>
      <View style={s.customerSetupHero}>
        <View style={s.customerSetupIcon}><Ionicons name="checkmark-circle" size={23} color={C.primaryDark} /></View>
        <Text style={s.customerSetupEyebrow}>READY WHEN YOU ARE</Text>
        <Text style={s.customerSetupTitle}>Your account is almost ready.</Text>
        <Text style={s.customerSetupBody}>Check the details below. You can request a service or update your service address any time.</Text>
      </View>
      <View style={s.summaryCard}>
        <Text style={s.summaryLabel}>YOUR ACCOUNT</Text>
        <Text style={s.summaryValue}>{name || "Your name"}</Text>
        <Text style={s.summaryDetail}>{email}</Text>
        <Text style={s.summaryDetail}>{nigeriaPhoneE164(phone)}</Text>
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>YOUR NEIGHBOURHOOD</Text>
        <Text style={s.summaryValue}>{area}</Text>
        <Text style={s.summaryDetail}>{address}</Text>
      </View>
      <View style={s.locationNextCard}><Ionicons name="sparkles-outline" size={19} color={C.primary} /><View style={{ flex: 1 }}><Text style={s.locationNextTitle}>What happens next?</Text><Text style={s.locationNextText}>Once your account is created, choose a service, tell us what you need and we'll look for an available helper nearby. You won't be asked to pay before a helper is matched.</Text></View></View>
    </> : null}
    <PrimaryButton label={onboardingStep === 1 ? "Create my account" : locationStatus === "loading" ? "Finding your location…" : "Continue"} icon={onboardingStep === 1 ? "checkmark" : "arrow-forward"} disabled={authSubmitting || (onboardingStep === 0 && (!locationPoint || locationStatus !== "granted"))} onPress={() => { if (onboardingStep === 0) { if (!locationPoint || locationStatus !== "granted") { void captureCustomerLocation(); return; } setOnboardingStep(1); } else void toCustomer("signup"); }} />
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "helper-application") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => helperStep === 0 ? setRoute("login") : setHelperStep(helperStep - 1)} label="Previous" />
    <Text style={s.stepEyebrow}>HELPER APPLICATION · STEP {helperStep + 1} OF 4</Text><Progress step={helperStep} total={4} />
    {helperStep === 0 ? <><Text style={s.formTitle}>Let's get to know you.</Text><Text style={s.formDescription}>Use your real details. Our team may call or message you on WhatsApp during the manual review.</Text><Field label="Full legal name" value={name} onChangeText={setName} placeholder="Name on your identity record" autoCapitalize="words" /><Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" /><NigeriaPhoneField label="Primary phone number" value={phone} onChangeText={setPhone} /><NigeriaPhoneField label="WhatsApp number" value={whatsappPhone} onChangeText={setWhatsappPhone} /><Pressable accessibilityRole="button" onPress={() => setWhatsappPhone(phone)} style={{ alignSelf: "flex-start", paddingVertical: 8 }}><Text style={{ color: C.primary, fontSize: 12, fontWeight: "700" }}>My WhatsApp is the same as my phone</Text></Pressable></> : null}
    {helperStep === 1 ? <><Text style={s.formTitle}>Enter your NIN.</Text><Text style={s.formDescription}>Enter your 11-digit National Identification Number. Our authorised team will check it manually before approving your helper profile.</Text>
      <Field label="11-digit National Identification Number" value={ninNumber} onChangeText={(value) => setNinNumber(value.replace(/\D/g, "").slice(0, 11))} placeholder="Enter your NIN" keyboardType="phone-pad" autoCapitalize="none" />
      <View style={s.mediaNotice}><Ionicons name="shield-checkmark-outline" size={18} color={C.primary} /><Text style={s.mediaNoticeText}>Your NIN is encrypted and kept private. Only an authorised reviewer can open it. No selfie, face scan or biometric check is required.</Text></View>
    </> : null}
    {helperStep === 2 ? <><Text style={s.formTitle}>What can you help with?</Text><Text style={s.formDescription}>Choose every service you can confidently provide. You can update these later.</Text><View style={s.serviceChoices}>{SERVICES.map((item) => { const chosen = selectedServices.includes(item.id); return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={item.name} key={item.id} onPress={() => toggleItem(selectedServices, item.id, setSelectedServices)} style={[s.serviceChoice, chosen && s.serviceChoiceActive]}><View style={[s.serviceChoiceIcon, { backgroundColor: item.background }]}><Ionicons name={item.icon as keyof typeof Ionicons.glyphMap} size={18} color={item.color} /></View><Text style={[s.serviceChoiceText, chosen && s.choiceTextActive]}>{item.name}</Text><Ionicons name={chosen ? "checkbox" : "square-outline"} size={19} color={chosen ? C.primary : C.subtle} /></Pressable>; })}</View></> : null}
    {helperStep === 3 ? <><Text style={s.formTitle}>Where do you work?</Text><Text style={s.formDescription}>Search for any street, neighbourhood or city. We’ll look up its address and add the neighbourhood to your coverage.</Text>
      <View style={s.fieldWrap}><Text style={s.fieldLabel}>Search work location</Text><TextInput accessibilityLabel="Search work location" value={helperLocationSearch} onChangeText={setHelperLocationSearch} onSubmitEditing={() => { void addHelperCoverageLocation(); }} returnKeyType="search" placeholder="e.g. Ekosodin, Benin City" placeholderTextColor={C.subtle} autoCapitalize="words" style={s.field} /></View>
      <PrimaryButton label={helperLocationLoading ? "Searching location…" : "Search and add location"} icon="search-outline" disabled={helperLocationLoading || !helperLocationSearch.trim()} onPress={() => { void addHelperCoverageLocation(); }} />
      {helperLocationAddress ? <View style={s.mediaNotice}><Ionicons name="location" size={18} color={C.primary} /><View style={{ flex: 1 }}><Text style={s.captureTitle}>Address found</Text><Text style={s.mediaNoticeText}>{helperLocationAddress}</Text></View></View> : null}
      {helperLocationMessage ? <Text style={s.demoNoteText}>{helperLocationMessage}</Text> : null}
      <Text style={s.fieldLabel}>Popular areas (optional shortcuts)</Text><View style={s.choiceGrid}>{SERVICE_AREAS.map((item) => { const chosen = selectedAreas.includes(item); return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={item} key={item} onPress={() => toggleItem(selectedAreas, item, setSelectedAreas)} style={[s.choiceChip, chosen && s.choiceChipActive]}><Text style={[s.choiceText, chosen && s.choiceTextActive]}>{item}</Text>{chosen ? <Ionicons name="checkmark-circle" size={15} color={C.primary} /> : null}</Pressable>; })}</View>
      {selectedAreas.length ? <View style={s.mediaNotice}><Ionicons name="checkmark-circle" size={18} color={C.primary} /><Text style={s.mediaNoticeText}>Your work coverage: {selectedAreas.join(" · ")}</Text></View> : null}
      <View style={s.availabilityCard}><View style={{ flex: 1 }}><Text style={s.valueTitle}>Ready to receive work</Text><Text style={s.valueDetail}>You can change your availability whenever you need.</Text></View><Switch accessibilityLabel="Available for work" value={helperAvailable} onValueChange={setHelperAvailable} trackColor={{ false: C.line, true: C.primarySoft }} thumbColor={helperAvailable ? C.primary : "#FFFFFF"} /></View><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: verificationConsent }} accessibilityLabel="Agree to helper verification checks" onPress={() => setVerificationConsent(!verificationConsent)} style={s.consentRow}><Ionicons name={verificationConsent ? "checkbox" : "square-outline"} size={22} color={verificationConsent ? C.primary : C.subtle} /><Text style={s.consentText}>I consent to Neighbourhood Help securely storing my NIN for manual review and contacting me by phone or WhatsApp to confirm my identity and contact details. I understand my helper profile and job access stay hidden until the team approves my application.</Text></Pressable></> : null}
    <PrimaryButton label={authSubmitting ? "Saving application…" : helperStep === 3 ? "Submit application" : "Continue"} icon={helperStep === 3 ? "send-outline" : "arrow-forward"} disabled={authSubmitting} onPress={() => { if (helperStep === 0 && (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !isValidNigeriaPhone(phone) || !isValidNigeriaPhone(whatsappPhone))) { Alert.alert("Complete your details", "Add your full name, valid email, phone number and WhatsApp number."); return; } if (helperStep === 1 && !/^\d{11}$/.test(ninNumber)) { Alert.alert("Check your NIN", "Enter all 11 digits of your National Identification Number."); return; } if (helperStep === 2 && !selectedServices.length) { Alert.alert("Choose your services", "Select at least one service you can provide."); return; } if (helperStep === 3 && !selectedAreas.length) { Alert.alert("Choose your coverage", "Select at least one neighbourhood you can cover."); return; } if (helperStep === 3 && !verificationConsent) { Alert.alert("Verification consent needed", "Consent to manual identity review and contact before submitting."); return; } if (helperStep < 3) setHelperStep(helperStep + 1); else submitHelperApplication(); }} />
  </ScrollView></AnimatedKeyboardAvoidingView>;

  const statusIsApproved = hasApplication?.remoteStatus === "approved";
  const statusIsRejected = hasApplication?.remoteStatus === "rejected";
  const needsInfo = hasApplication?.remoteStatus === "more_information_required";
  const statusTitle = statusIsApproved ? "Application approved"
    : statusIsRejected ? "Application not approved"
    : needsInfo ? "More information needed"
    : "We’ll get back to you within 24 hours";
  const statusDescription = statusIsApproved
    ? "Your helper application has been approved. You can now continue with helper setup."
    : statusIsRejected
      ? "Your application was not approved. Contact support if you need clarification."
      : needsInfo
        ? "Our review team needs an additional detail. Check your account or contact support."
        : "Your application is received. Our team is manually checking your NIN and phone details. We may call or message you on WhatsApp during the next 24 hours.";
  return <Animated.View style={[s.centerPage, routeMotionStyle]}>
    <View style={s.successIcon}><Ionicons name={statusIsApproved ? "checkmark-circle-outline" : "time-outline"} size={31} color={C.primary} /></View>
    <Text style={s.reviewEyebrow}>APPLICATION RECEIVED</Text>
    <Text style={s.formTitle}>{statusTitle}</Text>
    <Text style={s.formDescription}>{statusDescription}</Text>
    <View style={s.reviewStatus}>
      <View style={s.pendingDot} />
      <View style={{ flex: 1 }}>
        <Text style={s.valueTitle}>{statusIsApproved ? "Approved by Neighbourhood Help" : statusIsRejected ? "Review decision recorded" : needsInfo ? "Action required" : "Manual review pending"}</Text>
        <Text style={s.valueDetail}>{statusIsApproved ? "Your helper profile can now be activated." : "You can still sign in and use the customer side of the app while we review. Your helper profile will not be shown to customers and you cannot receive jobs until approval."}</Text>
      </View>
    </View>
    {hasApplication ? <View style={s.summaryCard}>
      <Text style={s.summaryLabel}>APPLICATION DETAILS</Text>
      <Text style={s.summaryValue}>{hasApplication.fullName}</Text>
      <Text style={s.summaryDetail}>{hasApplication.email}</Text>
      <Text style={s.summaryDetail}>Phone: {hasApplication.phone}</Text>
      <Text style={s.summaryDetail}>WhatsApp: {hasApplication.whatsappPhone || hasApplication.phone}</Text>
      {hasApplication.ninLast4 ? <Text style={s.summaryDetail}>NIN ending {hasApplication.ninLast4}</Text> : null}
      <Text style={s.summaryDetail}>Submitted: {new Date(hasApplication.submittedAt).toLocaleString()}</Text>
      {hasApplication.reviewDueAt ? <Text style={s.summaryDetail}>Review due: {new Date(hasApplication.reviewDueAt).toLocaleString()}</Text> : <Text style={s.summaryDetail}>Review target: within 24 hours</Text>}
      <Text style={s.summaryDetail}>{hasApplication.services.map((id) => SERVICES.find((service) => service.id === id)?.shortName ?? id).join(" · ")}</Text>
      <Text style={s.summaryDetail}>{hasApplication.areas.join(" · ")}</Text>
    </View> : null}
    <PrimaryButton label="Open customer app" icon="arrow-forward" onPress={onExploreDemo} />
    <Text style={s.bottomNote}>Submitting an application does not make you a helper automatically. Your helper profile and job access remain hidden until an authorised reviewer approves you.</Text>
  </Animated.View>;
}


export function HelperApplicationStatusScreen({ application, onBack, onEdit, onPreviewHelper, onRefresh }: {
  application: HelperApplicationDraft;
  onBack: () => void;
  onEdit: () => void;
  onPreviewHelper: () => void;
  onRefresh?: () => void;
}) {
  const remoteStatus = application.remoteStatus;
  const statusTitle = remoteStatus === "approved" ? "Application approved"
    : remoteStatus === "rejected" ? "Application not approved"
    : remoteStatus === "more_information_required" ? "More information needed"
    : "We’ll get back to you within 24 hours";
  const statusDescription = remoteStatus === "approved"
    ? "Your helper application has been approved."
    : remoteStatus === "rejected"
      ? "Your application was not approved. Contact support if you need clarification."
      : remoteStatus === "more_information_required"
        ? "Our review team needs an additional detail. Please check your account."
        : "Our team is manually checking your NIN and contact details. We may call or WhatsApp you during the next 24 hours.";
  return <ScrollView style={s.screen} contentContainerStyle={s.statusScroll} showsVerticalScrollIndicator={false}>
    <View style={{ paddingTop: 4, alignSelf: "stretch" }}><BackBar onBack={onBack} /></View>
    <View style={s.statusContent}>
      <View style={s.successIcon}><Ionicons name={remoteStatus === "approved" ? "checkmark-circle-outline" : "time-outline"} size={31} color={C.primary} /></View>
      <Text style={s.reviewEyebrow}>HELPER APPLICATION</Text>
      <Text style={[s.formTitle, { textAlign: "center", marginTop: 8 }]}>{statusTitle}</Text>
      <Text style={[s.formDescription, { textAlign: "center" }]}>{statusDescription}</Text>
      <View style={s.summaryCard}>
        <Text style={s.summaryLabel}>APPLICATION DETAILS</Text>
        <Text style={s.summaryValue}>{application.fullName}</Text>
        <Text style={s.summaryDetail}>{application.email}</Text>
        <Text style={s.summaryDetail}>Phone: {application.phone}</Text>
        <Text style={s.summaryDetail}>WhatsApp: {application.whatsappPhone || application.phone}</Text>
        {application.ninLast4 ? <Text style={s.summaryDetail}>NIN ending {application.ninLast4}</Text> : null}
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>MANUAL REVIEW</Text>
        <Text style={s.summaryDetail}>Status: {(application.manualNinStatus ?? "pending").replaceAll("_", " ")}</Text>
        <Text style={s.summaryDetail}>Your NIN is encrypted. Only an authorised reviewer can view it.</Text>
        {application.reviewDueAt ? <Text style={s.summaryDetail}>Review due: {new Date(application.reviewDueAt).toLocaleString()}</Text> : <Text style={s.summaryDetail}>Our team aims to review it within 24 hours.</Text>}
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>SERVICES</Text>
        <Text style={s.summaryDetail}>{application.services.map((id) => SERVICES.find((item) => item.id === id)?.shortName ?? id).join(" · ")}</Text>
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>COVERAGE AREAS</Text>
        <Text style={s.summaryDetail}>{application.areas.join(" · ")}</Text>
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>SUBMITTED</Text>
        <Text style={s.summaryDetail}>{new Date(application.submittedAt).toLocaleString()}</Text>
      </View>
      <View style={s.reviewStatus}><View style={s.pendingDot} /><View style={{ flex: 1 }}><Text style={s.valueTitle}>{remoteStatus === "approved" ? "Approved by review" : remoteStatus === "rejected" ? "Review decision recorded" : "Manual review pending"}</Text><Text style={s.valueDetail}>You can still use your customer account while we review. Your helper profile and job access remain hidden until an authorised reviewer approves the application.</Text></View></View>
      {onRefresh ? <PrimaryButton label="Refresh application status" secondary icon="refresh-outline" onPress={onRefresh} /> : null}
      <PrimaryButton label="Edit application details" secondary icon="create-outline" onPress={onEdit} />
      {remoteStatus === "approved" ? <PrimaryButton label="Open helper workspace preview" secondary icon="briefcase-outline" onPress={onPreviewHelper} /> : null}
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.background },
  phoneOrDivider: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, marginBottom: 18 },
  phoneDividerLine: { height: 1, backgroundColor: C.line, flex: 1 },
  phoneOrText: { color: C.subtle, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 },
  phoneSocialButton: { minHeight: 54, borderRadius: 15, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, marginBottom: 14, paddingHorizontal: 20 },
  phoneSocialText: { color: C.ink, fontSize: 15, fontWeight: "500" },
  onboardingMapWrap: { borderRadius: 17, overflow: "hidden", borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginBottom: 13 },
  onboardingMap: { width: "100%", height: 150 },
  onboardingMapCaption: { flexDirection: "row", alignItems: "center", gap: 6, padding: 10 },
  onboardingMapCaptionText: { color: C.primary, fontSize: 10, fontWeight: "800" },
  authTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 18 },
  authHeroCard: { position: "relative", overflow: "hidden", backgroundColor: C.primaryDark, borderRadius: 24, padding: 20, marginBottom: 22, minHeight: 184 },
  authHeroEyebrow: { color: C.accent, fontSize: 9, fontWeight: "900", letterSpacing: 1.6, marginBottom: 11 },
  authHeroTitle: { color: "#FFFFFF", fontSize: 26, lineHeight: 32, letterSpacing: -0.7, fontWeight: "800", maxWidth: 280 },
  authHeroBody: { color: "#D9E9E0", fontSize: 12, lineHeight: 18, marginTop: 8, maxWidth: 280 },
  authHeroMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 17 },
  authHeroMeta: { flexDirection: "row", alignItems: "center", gap: 6 },
  authHeroMetaText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" },
  authHeroOrb: { position: "absolute", width: 150, height: 150, borderRadius: 75, right: -75, top: -62, backgroundColor: "rgba(255,255,255,0.07)" },
  authHeroOrbSmall: { position: "absolute", width: 62, height: 62, borderRadius: 31, right: 18, bottom: -30, backgroundColor: "rgba(217,243,109,0.18)" },
  authSectionEyebrow: { color: C.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  helperJoinCard: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: 12, padding: 13, borderRadius: 17, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginTop: 6 },
  helperJoinIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: C.primarySoft },
  helperJoinTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  helperJoinDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 3 },
  accountTypeStack: { gap: 10, marginTop: 4, marginBottom: 18 },
  accountTypeCard: { minHeight: 92, flexDirection: "row", alignItems: "center", gap: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 18, padding: 13 },
  accountTypeCardActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  accountTypeIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.surfaceMuted, alignItems: "center", justifyContent: "center" },
  accountTypeIconActive: { backgroundColor: C.primary },
  accountTypeTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  accountTypeTitleActive: { color: C.primaryDark },
  accountTypeDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 4 },
  accountTypeDetailActive: { color: C.ink },
  formSectionCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 15, marginBottom: 12 },
  formSectionTitle: { color: C.ink, fontSize: 13, fontWeight: "800", marginBottom: 4 },
  formSectionDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginBottom: 14 },
  inlineHint: { color: C.secondary, fontSize: 10, lineHeight: 15, flexDirection: "row", alignItems: "center", marginTop: -2 },
  customerSetupHero: { backgroundColor: C.primaryDark, borderRadius: 22, padding: 18, marginTop: 8, marginBottom: 17 },
  customerSetupIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: C.accent, alignItems: "center", justifyContent: "center", marginBottom: 13 },
  customerSetupEyebrow: { color: C.accent, fontSize: 9, letterSpacing: 1.4, fontWeight: "900", marginBottom: 7 },
  customerSetupTitle: { color: "#FFFFFF", fontSize: 23, lineHeight: 29, fontWeight: "800", letterSpacing: -0.5 },
  customerSetupBody: { color: "#E2EEE7", fontSize: 11, lineHeight: 17, marginTop: 7 },
  customerSetupSteps: { flexDirection: "row", flexWrap: "wrap", gap: 13, marginTop: 15 },
  customerSetupStep: { flexDirection: "row", alignItems: "center", gap: 6 },
  customerSetupStepText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" },
  locationStatusCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 13, marginBottom: 12 },
  locationStatusIcon: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: C.surfaceMuted },
  locationStatusIconDone: { backgroundColor: C.primarySoft },
  locationStatusTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  locationStatusDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 3 },
  locationPrivacyNote: { flexDirection: "row", alignItems: "flex-start", gap: 8, backgroundColor: C.primarySoft, borderRadius: 13, padding: 11, marginTop: 8, marginBottom: 12 },
  locationPrivacyText: { color: C.secondary, fontSize: 10, lineHeight: 15, flex: 1 },
  locationNextCard: { flexDirection: "row", alignItems: "flex-start", gap: 9, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 14, marginBottom: 12 },
  locationNextTitle: { color: C.ink, fontSize: 12, fontWeight: "800", marginBottom: 3 },
  locationNextText: { color: C.secondary, fontSize: 10, lineHeight: 15 },
  welcomeContent: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  welcomeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  logoRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 0 },
  logoMark: { width: 43, height: 43, borderRadius: 15, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  brand: { color: C.ink, fontSize: 16, fontWeight: "800", letterSpacing: -0.5 },
  brandSub: { color: C.primary, fontSize: 9, letterSpacing: 2.5, fontWeight: "900", marginTop: 2 },
  secureTag: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: C.primarySoft, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12 },
  secureTagText: { color: C.primary, fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  welcomeHero: { alignItems: "center", paddingTop: 34, paddingBottom: 18 },
  welcomeServiceCluster: { flexDirection: "row", justifyContent: "center", gap: 12, marginBottom: 22 },
  welcomeServiceIcon: { width: 52, height: 52, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  welcomeTrustChips: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", gap: 7, marginBottom: 16 },
  welcomeTrustChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 999, backgroundColor: C.primarySoft },
  welcomeTrustText: { color: C.primary, fontSize: 9, fontWeight: "700" },
  heroIllustration: { width: 180, height: 156, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  houseCircle: { width: 126, height: 126, borderRadius: 42, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-5deg" }] },
  heroSparkOne: { position: "absolute", right: 21, top: 20, width: 39, height: 39, borderRadius: 14, backgroundColor: C.accent, alignItems: "center", justifyContent: "center" },
  heroSparkTwo: { position: "absolute", left: 13, bottom: 18, width: 36, height: 36, borderRadius: 13, backgroundColor: C.surfaceMuted, alignItems: "center", justifyContent: "center" },
  welcomeEyebrow: { color: C.primary, fontSize: 9, letterSpacing: 1.8, fontWeight: "900", marginBottom: 9 },
  welcomeTitle: { color: C.ink, fontSize: 28, lineHeight: 36, letterSpacing: -0.7, fontWeight: "800", textAlign: "center", maxWidth: 340 },
  welcomeDescription: { color: C.secondary, fontSize: 13, lineHeight: 20, textAlign: "center", marginTop: 9, maxWidth: 310 },
  valueStack: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 19, paddingHorizontal: 14, paddingVertical: 4, marginBottom: 15 },
  valueRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  valueIcon: { width: 37, height: 37, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  valueTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  valueDetail: { color: C.secondary, fontSize: 11, lineHeight: 16, marginTop: 3 },
  action: { minHeight: 54, borderRadius: 16, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, paddingHorizontal: 16, marginTop: 9 },
  actionSecondary: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  actionText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  actionTextSecondary: { color: C.ink },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  helperLink: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 18, paddingVertical: 12 },
  helperLinkText: { color: C.primary, fontSize: 12, fontWeight: "800" },
  reviewLink: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 12 },
  reviewLinkText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  demoLink: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingVertical: 12 },
  demoLinkText: { color: C.secondary, fontSize: 11, fontWeight: "700", textDecorationLine: "underline" },
  operationsPreviewLink: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, marginTop: 2 },
  operationsPreviewText: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  bottomNote: { color: C.subtle, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 15 },
  formPage: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 34 },
  backBar: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 10, marginBottom: 17, alignSelf: "flex-start" },
  backLabel: { color: C.secondary, fontSize: 12, fontWeight: "700" },
  formTitle: { color: C.ink, fontSize: 27, lineHeight: 33, letterSpacing: -0.8, fontWeight: "800", marginTop: 23 },
  formDescription: { color: C.secondary, fontSize: 13, lineHeight: 20, marginTop: 7, marginBottom: 18 },
  fieldWrap: { marginBottom: 12 },
  fieldLabel: { color: C.ink, fontSize: 11, fontWeight: "800", marginBottom: 7 },
  field: { minHeight: 54, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 15, paddingHorizontal: 14, color: C.ink, fontSize: 14 },
  passwordEye: { position: "absolute", right: 8, bottom: 5, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  passwordToggle: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 10 },
  passwordToggleText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  forgotLink: { minHeight: 44, alignSelf: "flex-end", justifyContent: "center", paddingVertical: 10, marginTop: -4 },
  forgotText: { color: C.primary, fontSize: 11, fontWeight: "800" },
  authSwitch: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 18 },
  authSwitchText: { color: C.secondary, fontSize: 11 },
  authSwitchAction: { color: C.primary, fontSize: 11, fontWeight: "800" },
  demoNote: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 13, backgroundColor: C.primarySoft, marginTop: 8 },
  demoNoteText: { color: C.secondary, fontSize: 10, lineHeight: 15, flex: 1, marginTop: 10 },
  legalNote: { color: C.subtle, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 17 },
  centerPage: { flex: 1, backgroundColor: C.background, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 28 },
  largeIcon: { width: 62, height: 62, borderRadius: 21, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginTop: 8 },
  successIcon: { width: 72, height: 72, borderRadius: 25, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 17 },
  stepEyebrow: { color: C.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.3, marginTop: 10, marginBottom: 9 },
  progressTrack: { height: 5, backgroundColor: C.line, borderRadius: 8, overflow: "hidden", marginBottom: 14 },
  progressFill: { height: "100%", borderRadius: 8, backgroundColor: C.primary },
  choiceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, marginBottom: 14 },
  choiceChip: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  choiceChipActive: { backgroundColor: C.primary, borderColor: C.primary },
  choiceText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  choiceTextActive: { color: "#FFFFFF" },
  summaryCard: { alignSelf: "stretch", backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 19, padding: 16, marginVertical: 17 },
  summaryLabel: { color: C.primary, fontSize: 8, fontWeight: "900", letterSpacing: 1.4, marginBottom: 7 },
  summaryValue: { color: C.ink, fontSize: 14, fontWeight: "800", marginBottom: 3 },
  summaryDetail: { color: C.secondary, fontSize: 11, lineHeight: 17 },
  summaryDivider: { height: 1, backgroundColor: C.line, marginVertical: 12 },
  skipLink: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingVertical: 12 },
  skipText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  serviceChoices: { gap: 8, marginTop: 12 },
  serviceChoice: { minHeight: 54, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 10 },
  serviceChoiceActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  serviceChoiceIcon: { width: 33, height: 33, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  serviceChoiceText: { color: C.ink, fontSize: 11, fontWeight: "700", flex: 1 },
  availabilityCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.surface, padding: 14, borderRadius: 15, borderWidth: 1, borderColor: C.line, marginTop: 14 },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 9, paddingVertical: 14 },
  consentText: { color: C.secondary, fontSize: 10, lineHeight: 16, flex: 1 },
  reviewEyebrow: { color: C.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.5, marginBottom: 4 },
  reviewStatus: { flexDirection: "row", alignItems: "flex-start", gap: 11, padding: 15, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, alignSelf: "stretch", marginVertical: 13 },
  pendingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.amber, marginTop: 4 },
  captureCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 13, marginBottom: 10 },
  captureCardHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  captureIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  captureTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  captureDetail: { color: C.secondary, fontSize: 10, lineHeight: 15, marginTop: 3 },
  captureState: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, backgroundColor: C.surfaceMuted },
  captureStateDone: { backgroundColor: C.primarySoft },
  captureStateText: { color: C.subtle, fontSize: 8, fontWeight: "900", letterSpacing: 0.6 },
  captureStateTextDone: { color: C.primary },
  capturePreviewWrap: { flexDirection: "row", alignItems: "center", gap: 11, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  capturePreview: { width: 62, height: 62, borderRadius: 12, backgroundColor: C.surfaceMuted },
  capturePreviewTitle: { color: C.ink, fontSize: 11, fontWeight: "800" },
  removeImage: { minHeight: 44, alignSelf: "flex-start", justifyContent: "center", paddingVertical: 10 },
  removeImageText: { color: C.danger, fontSize: 10, fontWeight: "800" },
  captureActions: { flexDirection: "row", gap: 8, marginTop: 12 },
  captureAction: { flex: 1, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.background, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  captureActionText: { color: C.primary, fontSize: 10, fontWeight: "800" },
  mediaNotice: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, borderRadius: 13, backgroundColor: C.amberSoft, marginTop: 2, marginBottom: 8 },
  mediaNoticeText: { color: C.secondary, fontSize: 10, lineHeight: 15, flex: 1 },
  evidenceRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  evidenceThumb: { width: 42, height: 42, borderRadius: 11, backgroundColor: C.surfaceMuted, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  evidenceImage: { width: 42, height: 42 },
  evidenceTitle: { color: C.ink, fontSize: 11, fontWeight: "800" },
  evidenceStatus: { color: C.secondary, fontSize: 9, lineHeight: 14, marginTop: 2 },
  mediaStatusNote: { color: C.subtle, fontSize: 9, lineHeight: 14, marginTop: 2, marginBottom: 4 },
  statusScroll: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 36 },
  statusContent: { alignItems: "center", paddingTop: 4 }
});
