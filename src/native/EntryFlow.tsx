import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo, Alert, Animated, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet,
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
  latitude: number;
  longitude: number;
}
interface Props {
  hasApplication?: HelperApplicationDraft | null;
  localCustomerEmail?: string | null;
  onCustomerAccess: (profile: CustomerEntryProfile, password: string, intent: "login" | "signup") => Promise<{ verificationRequired: boolean }>;
  onExploreDemo: () => void;
  onOperationsPreview: () => void;
  onHelperDemo: () => void;
  onHelperApplication: (application: HelperApplicationDraft) => Promise<void>;
}
type Route = "welcome" | "login" | "email-login" | "signup" | "forgot" | "forgot-sent" | "verification-pending" | "onboarding" | "helper-application" | "helper-review";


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

function normalizeNigeriaPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("234")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(0, 10);
}
function isValidNigeriaPhone(value: string): boolean { return /^[789]\d{9}$/.test(value); }
function nigeriaPhoneE164(value: string): string { return "+234" + value; }
function NigeriaPhoneField({ value, onChangeText }: { value: string; onChangeText: (value: string) => void }) {
  return <View style={s.fieldWrap}>
    <Text style={s.fieldLabel}>Phone number</Text>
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

export function EntryFlow({ hasApplication, localCustomerEmail, onCustomerAccess, onExploreDemo, onHelperDemo, onHelperApplication }: Props) {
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
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("");
  const [address, setAddress] = useState("");
  const [howHeardAboutUs, setHowHeardAboutUs] = useState("");
  const [locationPoint, setLocationPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState<"idle" | "loading" | "granted" | "denied" | "error">("idle");
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [helperStep, setHelperStep] = useState(0);
  const [selectedServices, setSelectedServices] = useState<string[]>(["waste", "water"]);
  const [selectedAreas, setSelectedAreas] = useState<string[]>(["Yaba"]);
  const [helperAvailable, setHelperAvailable] = useState(true);
  const [verificationConsent, setVerificationConsent] = useState(false);
  const [profilePhotoUri, setProfilePhotoUri] = useState<string | undefined>();
  const [identityDocumentFrontUri, setIdentityDocumentFrontUri] = useState<string | undefined>();
  const [identityDocumentBackUri, setIdentityDocumentBackUri] = useState<string | undefined>();
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const authSubmitLock = useRef(false);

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
  }, [route, onboardingStep, locationStatus]);

  const toCustomer = async (intent: "login" | "signup") => {
    if (authSubmitLock.current) return;
    authSubmitLock.current = true;
    setAuthSubmitting(true);
    try {
      const profile = {
        name: name.trim() || email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) || "Neighbour",
        email: email.trim().toLowerCase(), phone: nigeriaPhoneE164(phone), area, address: address.trim(),
        howHeardAboutUs, latitude: locationPoint?.latitude ?? 0, longitude: locationPoint?.longitude ?? 0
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
    setName(""); setEmail(""); setPhone(initialPhone); setPassword(""); setConfirmPassword("");
    setHowHeardAboutUs(""); setArea(""); setAddress(""); setLocationPoint(null); setLocationStatus("idle");
    setOnboardingStep(0); setRoute("signup");
  };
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
  const submitSignup = () => {
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !isValidNigeriaPhone(phone) || !howHeardAboutUs || password.length < 10) {
      Alert.alert("Complete your details", "Add your name, valid email, a valid 10-digit Nigerian phone number, how you heard about us and a password with at least 10 characters."); return;
    }
    if (password !== confirmPassword) { Alert.alert("Passwords don't match", "Check both password fields and try again."); return; }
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
        mediaTypes: ["images"], allowsEditing: true,
        aspect: field === "profile" ? [1, 1] : [4, 3], quality: 0.75,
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
  const submitHelperApplication = async () => {
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !isValidNigeriaPhone(phone)) {
      Alert.alert("Complete your details", "Add your name, valid email and a valid 10-digit Nigerian phone number first."); return;
    }
    if (!selectedServices.length || !selectedAreas.length) {
      Alert.alert("Choose your coverage", "Select at least one service and one area."); return;
    }
    if (!verificationConsent) {
      Alert.alert("Verification consent needed", "Confirm that you can provide the required identity and profile checks during review."); return;
    }
    const application: HelperApplicationDraft = {
      fullName: name.trim(), email: email.trim().toLowerCase(), phone: nigeriaPhoneE164(phone),
      services: selectedServices, areas: selectedAreas, available: helperAvailable,
      verificationConsent: true, profilePhotoUri, identityDocumentFrontUri, identityDocumentBackUri,
      status: "pending", submittedAt: new Date().toISOString()
    };
    try {
      await onHelperApplication(application);
      setRoute("helper-review");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please sign in with a verified customer account before applying.";
      const needsAccount = message.toLowerCase().includes("sign in or create a customer account");
      Alert.alert(
        needsAccount ? "Sign in before applying" : "Application not submitted",
        needsAccount ? "Your application has not been submitted. Return to sign in or create a customer account, then open Your account → Become a helper to submit your details and verification images." : message,
        needsAccount ? [{ text: "Stay here", style: "cancel" }, { text: "Back to sign in", onPress: () => setRoute("login") }] : [{ text: "OK" }]
      );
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
    <PrimaryButton label="Continue with Google" secondary icon="logo-google" onPress={() => Alert.alert("Google sign-in isn't connected yet", "Use your phone number to begin account setup. Google sign-in will be available after its provider is configured.")} />
    <View style={s.authSwitch}><Text style={s.authSwitchText}>Already have an account?</Text><Pressable accessibilityRole="button" onPress={() => setRoute("email-login")}><Text style={s.authSwitchAction}>Log in</Text></Pressable></View>
    <Pressable accessibilityRole="button" onPress={() => { setName(""); setEmail(""); setPhone(""); setHelperStep(0); setRoute("helper-application"); }} style={s.helperLink}><Ionicons name="briefcase-outline" size={17} color={C.primary} /><Text style={s.helperLinkText}>Want to earn? Join as a helper</Text><Ionicons name="chevron-forward" size={16} color={C.primary} /></Pressable>
    {hasApplication ? <Pressable accessibilityRole="button" onPress={() => setRoute("helper-review")} style={s.reviewLink}><Text style={s.reviewLinkText}>Check my helper application status</Text><Ionicons name="chevron-forward" size={15} color={C.primary} /></Pressable> : null}
    <Pressable accessibilityRole="button" onPress={onExploreDemo} style={s.demoLink}><Text style={s.demoLinkText}>Explore app preview</Text></Pressable>
    <Text style={s.bottomNote}>Phone-first account setup is shown here. SMS OTP and Google authentication still need provider configuration; account creation currently uses email confirmation.</Text>
  </Animated.ScrollView>;
  if (route === "login") return <AnimatedKeyboardAvoidingView style={[s.phoneLoginScreen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.phoneLoginPage} showsVerticalScrollIndicator={false}>
      <View style={s.phoneLoginMain}>
        <Text style={s.phoneLoginTitle}>Enter your number</Text>
        <View style={s.phoneNumberField}>
          <View style={s.phoneCountry}>
            <Text accessibilityLabel="Nigeria" style={s.phoneFlag}>🇳🇬</Text>
            <Ionicons name="chevron-down" size={17} color="#7C8580" />
          </View>
          <Text style={s.phoneCountryCode}>+234</Text>
          <TextInput accessibilityLabel="Nigerian phone number" value={phone} onChangeText={(value) => setPhone(normalizeNigeriaPhoneInput(value))} placeholder="8012345678" placeholderTextColor="#858D88" keyboardType="phone-pad" maxLength={10} returnKeyType="done" onSubmitEditing={continueWithPhone} style={s.phoneNumberInput} />
        </View>
        <PrimaryButton label="Continue" disabled={authSubmitting} onPress={continueWithPhone} />
        <View style={s.phoneOrDivider}><View style={s.phoneDividerLine} /><Text style={s.phoneOrText}>Or</Text><View style={s.phoneDividerLine} /></View>
        <Pressable accessibilityRole="button" onPress={() => Alert.alert("Google sign-in isn't connected yet", "Google authentication will be available after its provider is configured.")} style={({ pressed }) => [s.phoneSocialButton, pressed && s.pressed]}>
          <Ionicons name="logo-google" size={25} color="#4285F4" /><Text style={s.phoneSocialText}>Sign in with Google</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => Alert.alert("Facebook sign-in isn't connected yet", "Facebook authentication will be available after its provider is configured.")} style={({ pressed }) => [s.phoneSocialButton, pressed && s.pressed]}>
          <Ionicons name="logo-facebook" size={25} color="#1877F2" /><Text style={s.phoneSocialText}>Sign in with Facebook</Text>
        </Pressable>
      </View>
      <View style={s.phoneLoginFooter}>
        <Text style={s.phoneLegalText}>By continuing, you agree to our <Text style={s.phoneLegalEmphasis}>Terms & Conditions</Text>, acknowledge our <Text style={s.phoneLegalEmphasis}>Privacy Policy</Text>, and confirm that you are at least 18 years old.</Text>
        <View style={s.authSwitch}><Text style={s.authSwitchText}>Already have an account?</Text><Pressable accessibilityRole="button" onPress={() => setRoute("email-login")}><Text style={s.authSwitchAction}>Sign in with email</Text></Pressable></View>
        <Pressable accessibilityRole="button" onPress={() => { setName(""); setEmail(""); setPhone(""); setHelperStep(0); setRoute("helper-application"); }} style={s.phoneHelperLink}><Text style={s.phoneHelperLinkText}>Join as a helper</Text></Pressable>
      </View>
    </ScrollView>
  </AnimatedKeyboardAvoidingView>;

  if (route === "email-login") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => setRoute("login")} label="Back to phone sign-in" /><Logo />
    <Text style={s.formTitle}>Sign in with email</Text><Text style={s.formDescription}>Use the email and password linked to your existing account.</Text>
    <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
    <View><Field label="Password" value={password} onChangeText={setPassword} placeholder="Enter your password" secureTextEntry={!showPassword} autoCapitalize="none" /><Pressable accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} onPress={() => setShowPassword(!showPassword)} style={s.passwordEye}><Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={18} color={C.secondary} /></Pressable></View>
    <Pressable accessibilityRole="button" onPress={() => { setRoute("forgot"); setPassword(""); }} style={s.forgotLink}><Text style={s.forgotText}>Forgot password?</Text></Pressable>
    <PrimaryButton label={authSubmitting ? "Signing in…" : "Sign in"} icon="arrow-forward" disabled={authSubmitting} onPress={submitEmailLogin} />
    <View style={s.authSwitch}><Text style={s.authSwitchText}>New to Neighbourhood Help?</Text><Pressable accessibilityRole="button" onPress={() => startSignup()}><Text style={s.authSwitchAction}>Create account</Text></Pressable></View>
    <View style={s.demoNote}><Ionicons name="shield-checkmark-outline" size={17} color={C.primary} /><Text style={s.demoNoteText}>Email and password sign-in is active. Phone verification is not connected yet.</Text></View>
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "signup") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => setRoute("login")} label="Back to phone sign-in" /><Logo />
    <Text style={s.formTitle}>Let's get you started.</Text><Text style={s.formDescription}>Create your customer account in a few steps.</Text>
    <NigeriaPhoneField value={phone} onChangeText={setPhone} />
    <Text style={s.demoNoteText}>Your phone number is collected first. SMS one-time-code sign-in is not active yet, so account setup still uses email confirmation.</Text>
    <Field label="Full name" value={name} onChangeText={setName} placeholder="Your full name" autoCapitalize="words" />
    <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
    <Text style={s.fieldLabel}>How did you hear about us?</Text>
    <View style={s.choiceGrid}>{["Instagram", "TikTok", "Facebook", "Google", "WhatsApp", "Friend or family", "University / campus", "Other"].map((source) => (
      <Pressable key={source} accessibilityRole="radio" accessibilityState={{ selected: howHeardAboutUs === source }} onPress={() => setHowHeardAboutUs(source)} style={[s.choiceChip, howHeardAboutUs === source && s.choiceChipActive]}>
        <Text style={[s.choiceText, howHeardAboutUs === source && s.choiceTextActive]}>{source}</Text>
        {howHeardAboutUs === source ? <Ionicons name="checkmark-circle" size={15} color={C.primary} /> : null}
      </Pressable>
    ))}</View>
    <Field label="Password" value={password} onChangeText={setPassword} placeholder="At least 10 characters" secureTextEntry={!showPassword} autoCapitalize="none" />
    <Field label="Confirm password" value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Enter your password again" secureTextEntry={!showPassword} autoCapitalize="none" />
    <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? "Hide passwords" : "Show passwords"} onPress={() => setShowPassword(!showPassword)} style={s.passwordToggle}><Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={16} color={C.secondary} /><Text style={s.passwordToggleText}>{showPassword ? "Hide passwords" : "Show passwords"}</Text></Pressable>
    <PrimaryButton label="Continue" icon="arrow-forward" disabled={authSubmitting} onPress={submitSignup} />
    <View style={s.authSwitch}><Text style={s.authSwitchText}>Already have an account?</Text><Pressable accessibilityRole="button" onPress={() => setRoute("email-login")}><Text style={s.authSwitchAction}>Sign in</Text></Pressable></View>
    <Text style={s.legalNote}>By continuing, you agree to use this preview responsibly. No payment or real service booking is made.</Text>
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "forgot") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => setRoute("email-login")} /><View style={s.largeIcon}><Ionicons name="lock-closed-outline" size={27} color={C.primary} /></View>
    <Text style={s.formTitle}>Reset your password.</Text><Text style={s.formDescription}>Enter the email address associated with your account.</Text>
    <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
    <PrimaryButton label="Continue" icon="arrow-forward" onPress={() => { if (!/^\S+@\S+\.\S+$/.test(email.trim())) { Alert.alert("Enter a valid email", "Check the email address and try again."); return; } setRoute("forgot-sent"); }} />
    <Text style={s.demoNoteText}>Password recovery is a screen preview only. No email is sent until a backend email service is connected.</Text>
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "forgot-sent") return <Animated.View style={[s.centerPage, routeMotionStyle]}><View style={s.successIcon}><Ionicons name="mail-open-outline" size={30} color={C.primary} /></View><Text style={s.formTitle}>Check your inbox.</Text><Text style={s.formDescription}>The password reset flow is ready for backend integration. In this preview, no message has actually been sent.</Text><PrimaryButton label="Back to sign in" onPress={() => setRoute("email-login")} /></Animated.View>;
  if (route === "verification-pending") return <Animated.View style={[s.centerPage, routeMotionStyle]}><View style={s.successIcon}><Ionicons name="mail-open-outline" size={30} color={C.primary} /></View><Text style={s.formTitle}>Confirm your email.</Text><Text style={s.formDescription}>We requested a confirmation link for {pendingEmail}. Open that link on this phone to return to Neighbourhood Help and finish signing in. You can also return here and sign in after confirming.</Text><PrimaryButton label="Back to sign in" onPress={() => { setRoute("email-login"); setPassword(""); }} /></Animated.View>;

  if (route === "onboarding") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => onboardingStep === 0 ? setRoute("signup") : setOnboardingStep(0)} label="Previous" />
    <Text style={s.stepEyebrow}>CUSTOMER SETUP · STEP {onboardingStep + 1} OF 2</Text><Progress step={onboardingStep} total={2} />
    {onboardingStep === 0 ? <>
      <View style={s.largeIcon}><Ionicons name="location" size={28} color={C.primary} /></View>
      <Text style={s.formTitle}>Find your neighbourhood.</Text>
      <Text style={s.formDescription}>We’ll find your location automatically, just like a ride-hailing app. Allow location access when your phone asks.</Text>
      <View style={s.summaryCard}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Ionicons name={locationStatus === "granted" ? "checkmark-circle" : locationStatus === "loading" ? "locate" : "navigate-circle-outline"} size={24} color={locationStatus === "granted" ? C.primary : C.secondary} />
          <View style={{ flex: 1 }}>
            <Text style={s.summaryValue}>{locationStatus === "granted" ? area : locationStatus === "loading" ? "Finding your location…" : "Location access is required"}</Text>
            <Text style={s.summaryDetail}>{locationStatus === "granted" ? address : locationStatus === "denied" ? "Allow location in your phone settings, then try again." : locationStatus === "error" ? "We couldn't get a GPS fix. Check that Location is turned on." : "Your phone will ask you to allow location while using the app."}</Text>
          </View>
        </View>
      </View>
      {locationPoint ? <View style={s.onboardingMapWrap}>
        <MapView accessibilityLabel="Map showing your detected current location" style={s.onboardingMap} region={{ latitude: locationPoint.latitude, longitude: locationPoint.longitude, latitudeDelta: 0.006, longitudeDelta: 0.006 }} scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}>
          <Marker coordinate={locationPoint} title="Your current location" description={area} pinColor={C.primary} />
        </MapView>
        <View style={s.onboardingMapCaption}><Ionicons name="checkmark-circle" size={15} color={C.primary} /><Text style={s.onboardingMapCaptionText}>{area || "Current GPS location"}</Text></View>
      </View> : null}
      {locationStatus !== "granted" ? <PrimaryButton label={locationStatus === "loading" ? "Finding location…" : "Try location again"} icon="locate-outline" disabled={locationStatus === "loading"} onPress={() => { void captureCustomerLocation(); }} /> : null}
      {locationStatus === "denied" || locationStatus === "error" ? <PrimaryButton label="Open phone location settings" secondary icon="settings-outline" onPress={() => { void Linking.openSettings().catch(() => Alert.alert("Settings unavailable", "Open your phone Settings, choose Apps → Neighbourhood Help → Permissions → Location, and allow access while using the app.")); }} /> : null}
      <Text style={s.demoNoteText}>Your location is detected from your phone automatically. You can change or revoke location permission from phone settings at any time.</Text>
    </> : null}
    {onboardingStep === 1 ? <>
      <View style={s.largeIcon}><Ionicons name="checkmark-circle" size={28} color={C.primary} /></View>
      <Text style={s.formTitle}>You're all set.</Text>
      <Text style={s.formDescription}>We'll use your actual location to look for helpers nearby. You can update your service address when you place a request.</Text>
      <View style={s.summaryCard}>
        <Text style={s.summaryLabel}>YOUR PROFILE</Text>
        <Text style={s.summaryValue}>{name || "Your name"}</Text>
        <Text style={s.summaryDetail}>{email}</Text>
        <Text style={s.summaryDetail}>{nigeriaPhoneE164(phone)}</Text>
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>DETECTED LOCATION</Text>
        <Text style={s.summaryValue}>{area}</Text>
        <Text style={s.summaryDetail}>{address}</Text>
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>HOW YOU FOUND US</Text>
        <Text style={s.summaryValue}>{howHeardAboutUs}</Text>
      </View>
    </> : null}
    <PrimaryButton label={onboardingStep === 1 ? "Create my account" : locationStatus === "loading" ? "Finding location…" : "Continue"} icon={onboardingStep === 1 ? "checkmark" : "arrow-forward"} disabled={authSubmitting || (onboardingStep === 0 && (!locationPoint || locationStatus !== "granted"))} onPress={() => { if (onboardingStep === 0) { if (!locationPoint || locationStatus !== "granted") { void captureCustomerLocation(); return; } setOnboardingStep(1); } else void toCustomer("signup"); }} />
  </ScrollView></AnimatedKeyboardAvoidingView>;

  if (route === "helper-application") return <AnimatedKeyboardAvoidingView style={[s.screen, routeMotionStyle]} behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formPage}>
    <BackBar onBack={() => helperStep === 0 ? setRoute("login") : setHelperStep(helperStep - 1)} label="Previous" />
    <Text style={s.stepEyebrow}>HELPER APPLICATION · STEP {helperStep + 1} OF 4</Text><Progress step={helperStep} total={4} />
    {helperStep === 0 ? <><Text style={s.formTitle}>Let's get to know you.</Text><Text style={s.formDescription}>These details help us identify your application and contact you during review.</Text><Field label="Full name" value={name} onChangeText={setName} placeholder="Your full name" autoCapitalize="words" /><Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" /><NigeriaPhoneField value={phone} onChangeText={setPhone} /></> : null}
    {helperStep === 1 ? <><Text style={s.formTitle}>Add your photos.</Text><Text style={s.formDescription}>These images help explain what a real verification process will ask for. You can use your camera or choose an existing image.</Text>
      <ImageCaptureCard title="Profile photo" detail="A clear, recent photo of your face." uri={profilePhotoUri} onCamera={() => chooseApplicationImage("profile", "camera")} onLibrary={() => chooseApplicationImage("profile", "library")} onRemove={() => setProfilePhotoUri(undefined)} />
      <ImageCaptureCard title="Identity document · Front" detail="The front of a government-issued identity document." uri={identityDocumentFrontUri} onCamera={() => chooseApplicationImage("front", "camera")} onLibrary={() => chooseApplicationImage("front", "library")} onRemove={() => setIdentityDocumentFrontUri(undefined)} />
      <ImageCaptureCard title="Identity document · Back" detail="The reverse side of the same identity document. This application currently requires both sides." uri={identityDocumentBackUri} onCamera={() => chooseApplicationImage("back", "camera")} onLibrary={() => chooseApplicationImage("back", "library")} onRemove={() => setIdentityDocumentBackUri(undefined)} />
      <View style={s.mediaNotice}><Ionicons name="shield-checkmark-outline" size={18} color={C.amber} /><Text style={s.mediaNoticeText}>Images stay on this device until you submit while signed in with a verified customer account. On submission, selected files upload to private storage and remain quarantined until security scanning and reviewer checks are complete.</Text></View>
    </> : null}
    {helperStep === 2 ? <><Text style={s.formTitle}>What can you help with?</Text><Text style={s.formDescription}>Choose every service you can confidently provide. You can update these later.</Text><View style={s.serviceChoices}>{SERVICES.map((item) => { const chosen = selectedServices.includes(item.id); return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={item.name} key={item.id} onPress={() => toggleItem(selectedServices, item.id, setSelectedServices)} style={[s.serviceChoice, chosen && s.serviceChoiceActive]}><View style={[s.serviceChoiceIcon, { backgroundColor: item.background }]}><Ionicons name={item.icon as keyof typeof Ionicons.glyphMap} size={18} color={item.color} /></View><Text style={[s.serviceChoiceText, chosen && s.choiceTextActive]}>{item.name}</Text><Ionicons name={chosen ? "checkbox" : "square-outline"} size={19} color={chosen ? C.primary : C.subtle} /></Pressable>; })}</View></> : null}
    {helperStep === 3 ? <><Text style={s.formTitle}>Where do you work?</Text><Text style={s.formDescription}>Start with the neighbourhoods you can reliably cover.</Text><View style={s.choiceGrid}>{SERVICE_AREAS.map((item) => { const chosen = selectedAreas.includes(item); return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={item} key={item} onPress={() => toggleItem(selectedAreas, item, setSelectedAreas)} style={[s.choiceChip, chosen && s.choiceChipActive]}><Text style={[s.choiceText, chosen && s.choiceTextActive]}>{item}</Text>{chosen ? <Ionicons name="checkmark-circle" size={15} color={C.primary} /> : null}</Pressable>; })}</View><View style={s.availabilityCard}><View style={{ flex: 1 }}><Text style={s.valueTitle}>Ready to receive work</Text><Text style={s.valueDetail}>You can change your availability whenever you need.</Text></View><Switch accessibilityLabel="Available for work" value={helperAvailable} onValueChange={setHelperAvailable} trackColor={{ false: "#D6DDD7", true: "#A6CDB8" }} thumbColor={helperAvailable ? C.primary : "#FFFFFF"} /></View><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: verificationConsent }} accessibilityLabel="Agree to helper verification checks" onPress={() => setVerificationConsent(!verificationConsent)} style={s.consentRow}><Ionicons name={verificationConsent ? "checkbox" : "square-outline"} size={22} color={verificationConsent ? C.primary : C.subtle} /><Text style={s.consentText}>I understand that helper approval requires identity, profile-photo and service checks before I can receive real customer requests.</Text></Pressable></> : null}
    <PrimaryButton label={helperStep === 3 ? "Submit application" : "Continue"} icon={helperStep === 3 ? "send-outline" : "arrow-forward"} onPress={() => { if (helperStep === 0 && (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || phone.trim().length < 7)) { Alert.alert("Complete your details", "Add your name, valid email and phone number."); return; } if (helperStep === 1 && (!profilePhotoUri || !identityDocumentFrontUri || !identityDocumentBackUri)) { Alert.alert("Add all verification images", "Choose your profile photo, identity document front and identity document back before continuing."); return; } if (helperStep === 2 && !selectedServices.length) { Alert.alert("Choose your services", "Select at least one service you can provide."); return; } if (helperStep === 3 && !selectedAreas.length) { Alert.alert("Choose your coverage", "Select at least one neighbourhood you can cover."); return; } if (helperStep === 3 && !verificationConsent) { Alert.alert("Verification consent needed", "Confirm that you understand the identity and profile checks before submitting."); return; } if (helperStep < 3) setHelperStep(helperStep + 1); else submitHelperApplication(); }} />
  </ScrollView></AnimatedKeyboardAvoidingView>;

  return <Animated.View style={[s.centerPage, routeMotionStyle]}>
    <View style={s.successIcon}><Ionicons name="time-outline" size={31} color={C.primary} /></View>
    <Text style={s.reviewEyebrow}>APPLICATION RECEIVED</Text><Text style={s.formTitle}>Thanks for stepping up.</Text>
    <Text style={s.formDescription}>{hasApplication?.remoteStatus ? "Your application has been saved to your account. The required security scans and reviewer checks must finish before you can receive real requests." : "Your application was received. Open your account to check its saved review status."}</Text>
    <View style={s.reviewStatus}><View style={s.pendingDot} /><View style={{ flex: 1 }}><Text style={s.valueTitle}>{hasApplication?.remoteStatus === "approved" ? "Approved by review" : hasApplication?.remoteStatus === "rejected" ? "Review decision recorded" : hasApplication?.remoteStatus === "more_information_required" ? "More information needed" : hasApplication?.remoteStatus === "under_review" ? "Under review" : "Awaiting review"}</Text><Text style={s.valueDetail}>Identity, profile photo and service details must pass security scanning and human review before real requests can be assigned.</Text></View></View>
    {hasApplication ? <View style={s.summaryCard}><Text style={s.summaryLabel}>APPLICATION DETAILS</Text><Text style={s.summaryValue}>{hasApplication.fullName}</Text><Text style={s.summaryDetail}>{hasApplication.email}</Text><Text style={s.summaryDetail}>{hasApplication.services.map((id) => SERVICES.find((service) => service.id === id)?.shortName ?? id).join(" · ")}</Text><Text style={s.summaryDetail}>{hasApplication.areas.join(" · ")}</Text></View> : null}
    <PrimaryButton label="Open customer app" icon="arrow-forward" onPress={onExploreDemo} />
    <PrimaryButton label="Preview the approved helper demo" secondary icon="briefcase-outline" onPress={onHelperDemo} />
    <Text style={s.bottomNote}>Submission does not automatically grant helper access. Live requests remain locked until every required verification check is accepted.</Text>
  </Animated.View>;
}


export function HelperApplicationStatusScreen({ application, onBack, onEdit, onPreviewHelper }: {
  application: HelperApplicationDraft;
  onBack: () => void;
  onEdit: () => void;
  onPreviewHelper: () => void;
}) {
  const remoteStatus = application.remoteStatus;
  const statusTitle = remoteStatus === "approved" ? "Application approved" : remoteStatus === "rejected" ? "Application not approved" : remoteStatus === "more_information_required" ? "More information needed" : remoteStatus === "under_review" ? "Under review" : "Submitted for review";
  const statusDescription = remoteStatus
    ? "Your application is saved to your account. A real reviewer must complete identity and profile checks before you can receive customer requests."
    : "This is a local preview only. No application has been submitted to a reviewer.";
  return <ScrollView style={s.screen} contentContainerStyle={s.statusScroll} showsVerticalScrollIndicator={false}>
    <View style={{ paddingTop: 4, alignSelf: "stretch" }}><BackBar onBack={onBack} /></View>
    <View style={s.statusContent}>
      <View style={s.successIcon}><Ionicons name="time-outline" size={31} color={C.primary} /></View>
      <Text style={s.reviewEyebrow}>HELPER APPLICATION</Text>
      <Text style={[s.formTitle, { textAlign: "center", marginTop: 8 }]}>{statusTitle}</Text>
      <Text style={[s.formDescription, { textAlign: "center" }]}>{statusDescription}</Text>
      <View style={s.summaryCard}>
        <Text style={s.summaryLabel}>APPLICATION DETAILS</Text>
        <Text style={s.summaryValue}>{application.fullName}</Text>
        <Text style={s.summaryDetail}>{application.email}</Text>
        <Text style={s.summaryDetail}>{application.phone}</Text>
        <View style={s.summaryDivider} />
        <Text style={s.summaryLabel}>APPLICATION EVIDENCE</Text>
        <EvidenceStatusRow title="Profile photo" uri={application.profilePhotoUri} evidence={application.evidenceStatus?.find((item) => item.kind === "profile_photo")} />
        <EvidenceStatusRow title="ID document · Front" uri={application.identityDocumentFrontUri} evidence={application.evidenceStatus?.find((item) => item.kind === "identity_front")} />
        <EvidenceStatusRow title="ID document · Back" uri={application.identityDocumentBackUri} evidence={application.evidenceStatus?.find((item) => item.kind === "identity_back")} />
        <Text style={s.mediaStatusNote}>Uploaded files are private. Uploading does not mean they are safe or approved. A malware scan and human verification must both pass before helper access is granted.</Text>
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
      <View style={s.reviewStatus}><View style={s.pendingDot} /><View style={{ flex: 1 }}><Text style={s.valueTitle}>{remoteStatus === "approved" ? "Approved by review" : remoteStatus === "rejected" ? "Review decision recorded" : remoteStatus === "more_information_required" ? "Action required" : "Verification still required"}</Text><Text style={s.valueDetail}>Only approved and photo-checked helpers can receive real customer requests. Application submission does not automatically grant helper access.</Text></View></View>
      <PrimaryButton label="Edit application details" secondary icon="create-outline" onPress={onEdit} />
      <PrimaryButton label="Preview the approved helper demo" secondary icon="briefcase-outline" onPress={onPreviewHelper} />
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.background },
  phoneLoginScreen: { flex: 1, backgroundColor: "#FFFFFF" },
  phoneLoginPage: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 18, justifyContent: "space-between" },
  phoneLoginMain: { flexGrow: 1, justifyContent: "center", paddingTop: 30, paddingBottom: 26 },
  phoneLoginTitle: { color: "#111111", fontSize: 27, lineHeight: 34, fontWeight: "800", letterSpacing: -0.7, textAlign: "center", marginBottom: 28 },
  phoneNumberField: { minHeight: 62, borderRadius: 14, backgroundColor: "#F0F2F1", flexDirection: "row", alignItems: "center", paddingHorizontal: 15, marginBottom: 12 },
  phoneCountry: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 13 },
  phoneFlag: { fontSize: 25 },
  phoneCountryCode: { color: "#111111", fontSize: 16, fontWeight: "500", marginRight: 12 },
  phoneNumberInput: { flex: 1, minHeight: 58, color: "#111111", fontSize: 16, paddingVertical: 10 },
  phoneOrDivider: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, marginBottom: 18 },
  phoneDividerLine: { height: 1, backgroundColor: "#E7E9E8", flex: 1 },
  phoneOrText: { color: "#111111", fontSize: 14 },
  phoneSocialButton: { minHeight: 58, borderRadius: 999, borderWidth: 1, borderColor: "#E6E8E7", backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, marginBottom: 14, paddingHorizontal: 20 },
  phoneSocialText: { color: "#111111", fontSize: 15, fontWeight: "500" },
  phoneLoginFooter: { alignItems: "center", paddingTop: 18 },
  phoneLegalText: { color: "#303533", fontSize: 11, lineHeight: 18, textAlign: "center", marginBottom: 10 },
  phoneLegalEmphasis: { color: "#202522", textDecorationLine: "underline" },
  phoneHelperLink: { paddingVertical: 8, alignItems: "center" },
  phoneHelperLinkText: { color: C.primary, fontSize: 11, fontWeight: "700" },
  onboardingMapWrap: { borderRadius: 17, overflow: "hidden", borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, marginBottom: 13 },
  onboardingMap: { width: "100%", height: 150 },
  onboardingMapCaption: { flexDirection: "row", alignItems: "center", gap: 6, padding: 10 },
  onboardingMapCaptionText: { color: C.primary, fontSize: 10, fontWeight: "800" },
  welcomeContent: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 34 },
  welcomeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  logoRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 0 },
  logoMark: { width: 43, height: 43, borderRadius: 15, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  brand: { color: C.ink, fontSize: 16, fontWeight: "800", letterSpacing: -0.5 },
  brandSub: { color: C.primary, fontSize: 9, letterSpacing: 2.5, fontWeight: "900", marginTop: 2 },
  secureTag: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: C.primarySoft, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 20 },
  secureTagText: { color: C.primary, fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  welcomeHero: { alignItems: "center", paddingTop: 34, paddingBottom: 18 },
  welcomeServiceCluster: { flexDirection: "row", justifyContent: "center", gap: 12, marginBottom: 22 },
  welcomeServiceIcon: { width: 52, height: 52, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  welcomeTrustChips: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", gap: 7, marginBottom: 16 },
  welcomeTrustChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 999, backgroundColor: C.primarySoft },
  welcomeTrustText: { color: C.primary, fontSize: 9, fontWeight: "700" },
  heroIllustration: { width: 180, height: 156, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  houseCircle: { width: 126, height: 126, borderRadius: 42, backgroundColor: "#E3EFE7", alignItems: "center", justifyContent: "center", transform: [{ rotate: "-5deg" }] },
  heroSparkOne: { position: "absolute", right: 21, top: 20, width: 39, height: 39, borderRadius: 14, backgroundColor: "#F8F0E3", alignItems: "center", justifyContent: "center" },
  heroSparkTwo: { position: "absolute", left: 13, bottom: 18, width: 36, height: 36, borderRadius: 13, backgroundColor: "#F7EAEC", alignItems: "center", justifyContent: "center" },
  welcomeEyebrow: { color: C.primary, fontSize: 9, letterSpacing: 1.8, fontWeight: "900", marginBottom: 9 },
  welcomeTitle: { color: C.ink, fontSize: 26, lineHeight: 33, letterSpacing: -0.6, fontWeight: "800", textAlign: "center", maxWidth: 340 },
  welcomeDescription: { color: C.secondary, fontSize: 13, lineHeight: 20, textAlign: "center", marginTop: 9, maxWidth: 310 },
  valueStack: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 19, paddingHorizontal: 14, paddingVertical: 4, marginBottom: 15 },
  valueRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#F0F2EF" },
  valueIcon: { width: 37, height: 37, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" },
  valueTitle: { color: C.ink, fontSize: 13, fontWeight: "800" },
  valueDetail: { color: C.secondary, fontSize: 11, lineHeight: 16, marginTop: 3 },
  action: { minHeight: 51, borderRadius: 15, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, paddingHorizontal: 16, marginTop: 9 },
  actionSecondary: { backgroundColor: C.primarySoft, borderWidth: 1, borderColor: "#D5E7DC" },
  actionText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  actionTextSecondary: { color: C.primary },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  helperLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 18, paddingVertical: 9 },
  helperLinkText: { color: C.primary, fontSize: 12, fontWeight: "800" },
  reviewLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 8 },
  reviewLinkText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  demoLink: { alignItems: "center", paddingVertical: 10 },
  demoLinkText: { color: C.secondary, fontSize: 11, fontWeight: "700", textDecorationLine: "underline" },
  operationsPreviewLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 8, marginTop: 2 },
  operationsPreviewText: { color: C.secondary, fontSize: 10, fontWeight: "700" },
  bottomNote: { color: C.subtle, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 15 },
  formPage: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 34 },
  backBar: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 10, marginBottom: 17, alignSelf: "flex-start" },
  backLabel: { color: C.secondary, fontSize: 12, fontWeight: "700" },
  formTitle: { color: C.ink, fontSize: 27, lineHeight: 33, letterSpacing: -0.8, fontWeight: "800", marginTop: 23 },
  formDescription: { color: C.secondary, fontSize: 13, lineHeight: 20, marginTop: 7, marginBottom: 18 },
  fieldWrap: { marginBottom: 12 },
  fieldLabel: { color: C.ink, fontSize: 11, fontWeight: "800", marginBottom: 7 },
  field: { minHeight: 51, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, color: C.ink, fontSize: 13 },
  passwordEye: { position: "absolute", right: 13, bottom: 16 },
  passwordToggle: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 4 },
  passwordToggleText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  forgotLink: { alignSelf: "flex-end", paddingVertical: 8, marginTop: -4 },
  forgotText: { color: C.primary, fontSize: 11, fontWeight: "800" },
  authSwitch: { flexDirection: "row", justifyContent: "center", gap: 5, paddingVertical: 18 },
  authSwitchText: { color: C.secondary, fontSize: 11 },
  authSwitchAction: { color: C.primary, fontSize: 11, fontWeight: "800" },
  demoNote: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 13, backgroundColor: C.primarySoft, marginTop: 8 },
  demoNoteText: { color: C.secondary, fontSize: 10, lineHeight: 15, flex: 1, marginTop: 10 },
  legalNote: { color: C.subtle, fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 17 },
  centerPage: { flex: 1, backgroundColor: C.background, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 28 },
  largeIcon: { width: 62, height: 62, borderRadius: 21, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginTop: 8 },
  successIcon: { width: 72, height: 72, borderRadius: 25, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 17 },
  stepEyebrow: { color: C.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.3, marginTop: 10, marginBottom: 9 },
  progressTrack: { height: 5, backgroundColor: "#E2E9E3", borderRadius: 8, overflow: "hidden", marginBottom: 14 },
  progressFill: { height: "100%", borderRadius: 8, backgroundColor: C.primary },
  choiceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, marginBottom: 14 },
  choiceChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 13, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  choiceChipActive: { backgroundColor: C.primarySoft, borderColor: "#BAD7C5" },
  choiceText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  choiceTextActive: { color: C.primary },
  summaryCard: { alignSelf: "stretch", backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 17, padding: 15, marginVertical: 17 },
  summaryLabel: { color: C.primary, fontSize: 8, fontWeight: "900", letterSpacing: 1.4, marginBottom: 7 },
  summaryValue: { color: C.ink, fontSize: 14, fontWeight: "800", marginBottom: 3 },
  summaryDetail: { color: C.secondary, fontSize: 11, lineHeight: 17 },
  summaryDivider: { height: 1, backgroundColor: C.line, marginVertical: 12 },
  skipLink: { alignItems: "center", paddingVertical: 12 },
  skipText: { color: C.secondary, fontSize: 11, fontWeight: "700" },
  serviceChoices: { gap: 8, marginTop: 12 },
  serviceChoice: { minHeight: 54, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 10 },
  serviceChoiceActive: { borderColor: "#BAD7C5", backgroundColor: "#F2F8F4" },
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
  captureState: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, backgroundColor: "#F2F3F0" },
  captureStateDone: { backgroundColor: C.primarySoft },
  captureStateText: { color: C.subtle, fontSize: 8, fontWeight: "900", letterSpacing: 0.6 },
  captureStateTextDone: { color: C.primary },
  capturePreviewWrap: { flexDirection: "row", alignItems: "center", gap: 11, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  capturePreview: { width: 62, height: 62, borderRadius: 12, backgroundColor: "#EEF1ED" },
  capturePreviewTitle: { color: C.ink, fontSize: 11, fontWeight: "800" },
  removeImage: { alignSelf: "flex-start", paddingVertical: 5 },
  removeImageText: { color: C.danger, fontSize: 10, fontWeight: "800" },
  captureActions: { flexDirection: "row", gap: 8, marginTop: 12 },
  captureAction: { flex: 1, minHeight: 42, borderRadius: 12, borderWidth: 1, borderColor: "#D5E7DC", backgroundColor: "#F7FAF7", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  captureActionText: { color: C.primary, fontSize: 10, fontWeight: "800" },
  mediaNotice: { flexDirection: "row", alignItems: "flex-start", gap: 9, padding: 12, borderRadius: 13, backgroundColor: "#FBF4E8", marginTop: 2, marginBottom: 8 },
  mediaNoticeText: { color: C.secondary, fontSize: 10, lineHeight: 15, flex: 1 },
  evidenceRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  evidenceThumb: { width: 42, height: 42, borderRadius: 11, backgroundColor: "#F0F2EF", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  evidenceImage: { width: 42, height: 42 },
  evidenceTitle: { color: C.ink, fontSize: 11, fontWeight: "800" },
  evidenceStatus: { color: C.secondary, fontSize: 9, lineHeight: 14, marginTop: 2 },
  mediaStatusNote: { color: C.subtle, fontSize: 9, lineHeight: 14, marginTop: 2, marginBottom: 4 },
  statusScroll: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 36 },
  statusContent: { alignItems: "center", paddingTop: 4 }
});
