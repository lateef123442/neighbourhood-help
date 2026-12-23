import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const admin = read("../admin-web/src/App.tsx");
const mobileApi = read("../src/native/api.ts");
const mobileApp = read("../App.tsx");
const statusScreen = read("../src/native/EntryFlow.tsx");
const model = read("../src/native/model.ts");
const helperApi = read("../supabase/functions/neighbourhood-help-helper-applications/index.ts");
const reviewApi = read("../supabase/functions/neighbourhood-help-verification-review/index.ts");
const migration = read("../supabase/migrations/20261223130000_helper_application_review_notes.sql");

test("admin sends a correction note with the review decision", () => {
  assert.match(admin, /applicantNote\.length < 5/);
  assert.match(admin, /reviewerNote: applicantNote/);
  assert.match(admin, /What should the applicant correct/);
});

test("the review note is stored and returned to both applicant and reviewer", () => {
  assert.match(helperApi, /reviewer_note/);
  assert.match(reviewApi, /p_reviewer_note/);
  assert.match(migration, /verification_reviews[\s\S]*reviewer_note/);
  assert.match(migration, /'reviewerNote',v_reviewer_note/);
  assert.match(migration, /'reviewer_note',ha\.reviewer_note/);
});

test("rejected applicants see the feedback and an apply-again action", () => {
  assert.match(statusScreen, /Application rejected/);
  assert.match(statusScreen, /Apply again/);
  assert.match(statusScreen, /application\.reviewerNote/);
  assert.match(model, /reviewerNote\?: string \| null/);
});

test("the decision notification includes the admin note and refreshes the application screen", () => {
  assert.match(migration, /insert into public\.notifications/);
  assert.match(mobileApi, /reviewerNote\?: string \| null/);
  assert.match(mobileApp, /refreshHelperApplicationStatus\(false\)/);
  assert.match(mobileApp, /An admin sent feedback/);
});

test("rejected latest applications start a new application while latest information requests are resumed", () => {
  const start = migration.indexOf("SELECT ha.*", migration.indexOf("Only the latest application controls"));
  const decisionQuery = migration.slice(start, start + 900);
  assert.match(decisionQuery, /ORDER BY ha.created_at DESC/);
  assert.doesNotMatch(decisionQuery, /AND ha.status = .more_information_required./);
  assert.match(decisionQuery, /v_application.id := NULL/);
});

test("Android identity image reads use Expo File bytes instead of fragile Blob slices", () => {
  assert.match(mobileApi, /File as ExpoFile \} from "expo-file-system"/);
  assert.match(mobileApi, /await file\.bytes\(\)/);
  assert.doesNotMatch(mobileApi, /file\.slice\(0, 12\)\.arrayBuffer\(\)/);
});


test("approval uses the uploaded NIN image and no longer requires retired typed-NIN ciphertext", () => {
  const approvalFix = read("../supabase/migrations/20261223140000_restore_image_based_helper_approval.sql");
  assert.match(approvalFix, /verification_evidence ve[\s\S]*kind='identity_front'[\s\S]*review_state <> 'rejected'/);
  assert.match(approvalFix, /set review_state='accepted'/);
  assert.match(approvalFix, /'reviewerNote',v_reviewer_note/);
  assert.doesNotMatch(approvalFix.slice(approvalFix.indexOf("create or replace function")), /MANUAL_NIN_REVIEW_REQUIRED/);
});

test("approval endpoint explains missing NIN image instead of returning an opaque server error", () => {
  assert.match(reviewApi, /NIN_DOCUMENT_REQUIRED/);
  assert.match(reviewApi, /security check before approval/);
});


test("approved helper applications route password and Google sign-ins straight to the helper dashboard", () => {
  assert.match(mobileApp, /async function activateCustomerAccount[\s\S]*getMyHelperApplication\(\)/);
  assert.match(mobileApp, /remoteApplication\.status === "approved"/);
  assert.match(mobileApp, /mode: approved \|\| helperSignup \? "helper" : "customer"/);
  assert.match(mobileApp, /const completeSignedInAccount = async/);
  assert.match(mobileApp, /await completeSignedInAccount\(authenticated\)/);
  assert.match(mobileApp, /Your helper application has been approved successfully/);
});

test("restored approved helper sessions reopen the helper workspace and refresh live helper access", () => {
  assert.match(mobileApp, /approvedHelperOnRestore/);
  assert.match(mobileApp, /\.\.\.\(approved \? \{ mode: "helper" as const \} : \{\}\)/);
  assert.match(mobileApp, /if \(!loaded \|\| state\.mode !== "helper" \|\| !currentAuthUserId\) return;[\s\S]*refreshLiveHelperWork\(\)/);
});

test("approval notifications refresh the decision without forcing approved helpers onto the application status page", () => {
  assert.match(mobileApp, /reference\.aggregateType === "helper_application"\) \{\s*void refreshHelperApplicationStatus\(false\)/);
  assert.match(mobileApp, /if \(approved\) \{[\s\S]*setView\("home"\)/);
});

test("approved helpers are automatically put online after location permission is granted", () => {
  assert.match(mobileApp, /enableOnlineAutomatically/);
  assert.match(mobileApp, /Location\.requestForegroundPermissionsAsync\(\)/);
  assert.match(mobileApp, /Location\.getCurrentPositionAsync\(\{ accuracy: Location\.Accuracy\.Balanced \}\)/);
  assert.match(mobileApp, /setHelperAvailability\(true, \{ latitude: position\.coords\.latitude, longitude: position\.coords\.longitude \}\)/);
  assert.doesNotMatch(mobileApp, /accessibilityLabel="Live helper availability"/);
  assert.match(mobileApp, /You're automatically available for requests/);
});


test("helper signup accounts remain in helper mode before and after application approval", () => {
  assert.match(mobileApp, /const helperSignup = profile\.accountType === "helper"/);
  assert.match(mobileApp, /mode: helperSignup \? "helper" : "customer"/);
  assert.match(mobileApp, /mode: approved \|\| helperSignup \? "helper" : "customer"/);
  assert.match(mobileApp, /if \(authenticated\.accountType === "helper"\)[\s\S]*setHelperAccountLocked\(true\)[\s\S]*mode: "helper"/);
});

test("helper-only accounts do not load customer requests or customer workflows", () => {
  assert.match(mobileApp, /if \(!helperOnly\) void \(async \(\) => \{[\s\S]*getCustomerRequests\(\)[\s\S]*getMyCustomerWorkflows\(\)/);
  assert.match(mobileApp, /if \(!helperOnlyOnRestore\) \{[\s\S]*getCustomerRequests\(\)/);
  assert.match(mobileApp, /if \(!helperOnlyOnRestore\) try \{[\s\S]*getMyCustomerWorkflows\(\)/);
});

test("helper-only routing blocks customer mode, customer screens, and admin screens", () => {
  assert.match(mobileApp, /if \(mode === "customer" && helperOnlyAccount\)/);
  assert.match(mobileApp, /helperOnlyViews: ViewId\[\]/);
  assert.doesNotMatch(mobileApp.slice(mobileApp.indexOf("const helperOnlyViews"), mobileApp.indexOf("const selectedRequest")), /"addresses"|"compose"|"operations-dashboard"|"admin-services"/);
  assert.match(mobileApp, /if \(helperOnlyAccount && currentAuthUserId && !helperOnlyViews\.includes\(view\)\)/);
  assert.match(mobileApp, /if \(helperOnlyAccount && currentAuthUserId\) \{ Alert\.alert\("Helper account only"/);
  assert.match(mobileApp, /!helperOnlyAccount \? <View style=\{styles\.modeCard\}>/);
});


test("helper notifications do not expose customer notification-preference controls", () => {
  assert.match(mobileApp, /onPreferences=\{helperOnlyAccount \? undefined :/);
  assert.match(mobileApp, /onPreferences\?: \(\) => void/);
  assert.match(mobileApp, /props\.onPreferences \? <AppButton label="Manage preferences"/);
});
