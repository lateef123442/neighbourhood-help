import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const internalToken = Deno.env.get("SMS_DISPATCH_TOKEN");
const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
const messagingServiceSid = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID");
const admin = url && serviceKey ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const equalSecret = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let diff=0; for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i); return diff===0; };

type QueueRow = { id: string; notification_id: string; user_id: string; attempts: number };
type NotificationRow = { id: string; kind: string; payload_reference: Record<string, unknown> };
type UserRow = { phone_e164: string | null; phone_verified_at: string | null; status: string; deleted_at: string | null };
type PreferenceRow = { sms_request_updates: boolean; sms_routine_reminders: boolean };

function smsText(kind: string): string | null {
  if (kind.startsWith("routine.")) return "Neighbourhood Help: A recurring service reminder is ready. Open the app to review your schedule.";
  switch (kind) {
    case "request.created": return "Neighbourhood Help: Your service request has been received. Open the app for details.";
    case "request.assigned": return "Neighbourhood Help: A helper has been assigned to your request. Open the app for the latest details.";
    case "request.status_updated": return "Neighbourhood Help: Your service request has an update. Open the app to review it.";
    case "request.completed": return "Neighbourhood Help: Your service is marked complete. Open the app to review and confirm it.";
    case "request.offers_created": return "Neighbourhood Help: A new service offer is available in your helper workspace. Open the app to review it.";
    case "request.cancelled": return "Neighbourhood Help: Your service request has been cancelled. Open the app for details.";
    case "helper.offer_declined":
    case "request.offer_declined": return "Neighbourhood Help: There is an update on your service request. Open the app for details.";
    default: return null;
  }
}

async function sendSms(to: string, body: string) {
  const form = new URLSearchParams({ To: to, MessagingServiceSid: messagingServiceSid!, Body: body });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid!)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const payload = await response.json().catch(() => null) as { sid?: string; code?: number; message?: string; status?: string } | null;
  if (!response.ok || !payload?.sid) throw new Error(`TWILIO_SEND_FAILED_${payload?.code ?? response.status}`);
  return payload.sid;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" },405);
  if (!admin || !internalToken) return json({ error: "SMS_WORKER_NOT_CONFIGURED" },503);
  const supplied = request.headers.get("x-sms-dispatch-token") ?? "";
  if (!equalSecret(supplied, internalToken)) return json({ error: "UNAUTHORIZED" },401);
  if (!accountSid || !authToken || !messagingServiceSid) return json({ error: "TWILIO_NOT_CONFIGURED" },503);

  const { data: claimed, error: claimError } = await admin.rpc("claim_sms_delivery_outbox", { p_limit: 25 });
  if (claimError) return json({ error: "SMS_QUEUE_UNAVAILABLE" },503);
  const queue = (claimed ?? []) as QueueRow[];
  let sent=0, suppressed=0, retried=0, failed=0;
  for (const item of queue) {
    try {
      const [notificationResult,userResult,prefsResult] = await Promise.all([
        admin.from("notifications").select("id,kind,payload_reference").eq("id",item.notification_id).eq("user_id",item.user_id).maybeSingle(),
        admin.from("users").select("phone_e164,phone_verified_at,status,deleted_at").eq("id",item.user_id).maybeSingle(),
        admin.from("notification_preferences").select("sms_request_updates,sms_routine_reminders").eq("user_id",item.user_id).maybeSingle(),
      ]);
      if (notificationResult.error || userResult.error || prefsResult.error) throw new Error("SMS_RECIPIENT_LOOKUP_FAILED");
      const notification = notificationResult.data as NotificationRow | null;
      const user = userResult.data as UserRow | null;
      const prefs = prefsResult.data as PreferenceRow | null;
      if (!notification || !user || !prefs || user.status !== "active" || user.deleted_at || !user.phone_e164 || !user.phone_verified_at) {
        await admin.from("sms_delivery_outbox").update({ status:"suppressed",locked_at:null,last_error_code:"RECIPIENT_NOT_ELIGIBLE" }).eq("id",item.id); suppressed++; continue;
      }
      const routine = notification.kind.startsWith("routine.");
      const optedIn = routine ? prefs.sms_routine_reminders : (notification.kind.startsWith("request.") || notification.kind.startsWith("helper.offer")) ? prefs.sms_request_updates : false;
      const body = smsText(notification.kind);
      if (!optedIn || !body) {
        await admin.from("sms_delivery_outbox").update({ status:"suppressed",locked_at:null,last_error_code:"CONSENT_REVOKED_OR_UNSUPPORTED" }).eq("id",item.id); suppressed++; continue;
      }
      const sid = await sendSms(user.phone_e164,body);
      const { error: updateError } = await admin.from("sms_delivery_outbox").update({ status:"sent",locked_at:null,provider_message_sid:sid,last_error_code:null,sent_at:new Date().toISOString() }).eq("id",item.id).eq("status","processing");
      if (updateError) { console.error("Could not mark SMS sent",{queueId:item.id}); failed++; } else sent++;
    } catch (error) {
      const code = error instanceof Error ? error.message.slice(0,120) : "SMS_DELIVERY_FAILED";
      const terminal = item.attempts >= 10;
      const delayMinutes = Math.min(6*60,Math.pow(2,Math.max(0,item.attempts-1)));
      await admin.from("sms_delivery_outbox").update({ status:terminal?"failed":"failed",locked_at:null,last_error_code:code,available_at:new Date(Date.now()+delayMinutes*60_000).toISOString() }).eq("id",item.id);
      retried++;
    }
  }
  return json({ claimed:queue.length,sent,suppressed,retried,failed });
});
