import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
const admin = url && service ? createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const auth = url && anon ? createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

type PaystackPayload = { status?: boolean; message?: string; data?: Record<string, unknown> & { status?: string; reference?: string; transfer_code?: string } };

async function paystackRequest(path: string, method: "GET" | "POST", body?: Record<string, unknown>) {
  if (!paystackSecret) throw new Error("PAYSTACK_NOT_CONFIGURED");
  const response = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: { Authorization: `Bearer ${paystackSecret}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null) as PaystackPayload | null;
  return { response, payload };
}

function transferStatus(status: string | undefined): "success" | "failed" | "reversed" | "pending" {
  const value = (status ?? "").toLowerCase();
  if (value === "success") return "success";
  if (value === "reversed") return "reversed";
  if (["failed", "abandoned", "blocked", "rejected"].includes(value)) return "failed";
  return "pending";
}

function transferMessage(status: string | undefined) {
  const value = (status ?? "").toLowerCase();
  if (value === "success") return "Your withdrawal has been confirmed by Paystack.";
  if (["otp", "received"].includes(value)) return "Your withdrawal is awaiting the required Paystack approval. Your available balance is safely reserved.";
  if (value === "pending") return "Paystack is processing your withdrawal. Your available balance is safely reserved.";
  if (value === "reversed") return "The bank transfer was reversed. The amount has been returned to your available balance.";
  if (["failed", "abandoned", "blocked", "rejected"].includes(value)) return "Paystack could not complete the transfer. The amount has been returned to your available balance.";
  return "Your withdrawal is being checked. Do not submit another withdrawal while it is processing.";
}

async function authenticate(request: Request) {
  if (!auth || !admin) throw new Error("BACKEND_NOT_CONFIGURED");
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) throw new Error("AUTH_REQUIRED");
  const { data, error } = await auth.auth.getUser(bearer[1].trim());
  if (error || !data.user) throw new Error("INVALID_SESSION");
  const { data: user, error: userError } = await admin.from("users").select("status,deleted_at").eq("id", data.user.id).maybeSingle();
  if (userError || !user || user.status !== "active" || user.deleted_at) throw new Error("ACCOUNT_NOT_ACTIVE");
  const { data: roles, error: roleError } = await admin.from("user_roles").select("role").eq("user_id", data.user.id);
  if (roleError || !roles?.some((row) => row.role === "helper")) throw new Error("HELPER_ACCESS_REQUIRED");
  const { data: profile, error: profileError } = await admin.from("helper_profiles").select("approval_state").eq("user_id", data.user.id).maybeSingle();
  if (profileError || !profile || profile.approval_state !== "approved") throw new Error("APPROVED_HELPER_REQUIRED");
  return data.user.id;
}

function errorResponse(error: unknown) {
  const code = error instanceof Error ? error.message : "PAYOUT_SERVICE_UNAVAILABLE";
  const known: Record<string, { status: number; message: string }> = {
    BACKEND_NOT_CONFIGURED: { status: 503, message: "Payout services are not configured yet. Please contact support." },
    PAYSTACK_NOT_CONFIGURED: { status: 503, message: "Paystack transfers are not configured yet. No withdrawal was sent." },
    AUTH_REQUIRED: { status: 401, message: "Sign in to view or withdraw your earnings." },
    INVALID_SESSION: { status: 401, message: "Your session has expired. Sign in again." },
    ACCOUNT_NOT_ACTIVE: { status: 403, message: "This account cannot withdraw earnings right now. Contact support." },
    HELPER_ACCESS_REQUIRED: { status: 403, message: "This feature is available to approved helpers only." },
    APPROVED_HELPER_REQUIRED: { status: 403, message: "Your helper account must be approved before withdrawals are available." },
    PAYOUT_ACCOUNT_REQUIRED: { status: 409, message: "Add and verify your bank account before withdrawing." },
    NO_AVAILABLE_BALANCE: { status: 409, message: "There is no available balance to withdraw yet." },
  };
  const item = known[code];
  return json({ error: { code, message: item?.message ?? "We could not complete that payout action. Please try again or contact support." } }, item?.status ?? 503);
}

async function getWallet(helperId: string) {
  const { data, error } = await admin!.rpc("get_helper_payout_wallet", { p_helper_id: helperId });
  if (error || !data) throw new Error("PAYOUT_WALLET_UNAVAILABLE");
  return data as Record<string, unknown>;
}

async function finalize(reference: string, transferCode: string | null, status: string) {
  const { data, error } = await admin!.rpc("finalize_helper_withdrawal", {
    p_provider_reference: reference, p_transfer_code: transferCode, p_provider_status: status,
  });
  if (error) throw new Error("WITHDRAWAL_STATUS_SAVE_FAILED");
  return data as Record<string, unknown>;
}

async function reconcileRecentWithdrawals(wallet: Record<string, unknown>) {
  if (!paystackSecret || !Array.isArray(wallet.recent_withdrawals)) return;
  for (const item of wallet.recent_withdrawals as Array<Record<string, unknown>>) {
    if (item.status !== "processing" || typeof item.provider_reference !== "string") continue;
    try {
      const checked = await paystackRequest(`/transfer/verify/${encodeURIComponent(item.provider_reference)}`, "GET");
      if (!checked.response.ok || !checked.payload?.status || !checked.payload.data) continue;
      const providerStatus = String(checked.payload.data.status ?? "pending");
      const code = typeof checked.payload.data.transfer_code === "string" ? checked.payload.data.transfer_code : null;
      await finalize(item.provider_reference, code, transferStatus(providerStatus));
    } catch {
      // A network problem must never release a reserved balance or create a new reference.
    }
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } }, 405);
  try {
    const helperId = await authenticate(request);
    const raw = await request.text();
    if (raw.length > 200_000) return json({ error: { code: "PAYLOAD_TOO_LARGE" } }, 413);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw) as Record<string, unknown>; } catch { return json({ error: { code: "INVALID_JSON" } }, 400); }

    if (input.action === "wallet") {
      let wallet = await getWallet(helperId);
      await reconcileRecentWithdrawals(wallet);
      wallet = await getWallet(helperId);
      return json({ data: wallet });
    }

    if (input.action === "banks") {
      const { response, payload } = await paystackRequest("/bank?currency=NGN&perPage=100", "GET");
      if (!response.ok || !payload?.status || !Array.isArray(payload.data)) return json({ error: { code: "BANK_LIST_UNAVAILABLE", message: "The bank list could not be loaded. Try again shortly." } }, 503);
      const banks = payload.data.filter((bank) => bank && typeof bank.name === "string" && (typeof bank.code === "string" || typeof bank.code === "number"))
        .map((bank) => ({ name: String(bank.name), code: String(bank.code), active: bank.active !== false }));
      return json({ data: { banks: banks.filter((bank) => bank.active).sort((a, b) => a.name.localeCompare(b.name)) } });
    }

    if (input.action === "resolve_account") {
      const accountNumber = typeof input.accountNumber === "string" ? input.accountNumber.trim() : "";
      const bankCode = typeof input.bankCode === "string" ? input.bankCode.trim() : "";
      if (!/^\d{10}$/.test(accountNumber) || !/^[A-Za-z0-9_-]{2,12}$/.test(bankCode)) return json({ error: { code: "INVALID_BANK_DETAILS", message: "Enter a valid 10-digit account number and choose a bank." } }, 400);
      const path = `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`;
      const { response, payload } = await paystackRequest(path, "GET");
      if (!response.ok || !payload?.status || typeof payload.data?.account_name !== "string" || !payload.data.account_name.trim()) {
        return json({ error: { code: "ACCOUNT_RESOLUTION_FAILED", message: "We could not verify those bank details. Check the account number and bank." } }, 422);
      }
      return json({ data: { account_name: payload.data.account_name.trim(), account_number_last4: accountNumber.slice(-4) } });
    }

    if (input.action === "save_account") {
      if (!paystackSecret) throw new Error("PAYSTACK_NOT_CONFIGURED");
      const accountNumber = typeof input.accountNumber === "string" ? input.accountNumber.trim() : "";
      const bankCode = typeof input.bankCode === "string" ? input.bankCode.trim() : "";
      if (!/^\d{10}$/.test(accountNumber) || !/^[A-Za-z0-9_-]{2,12}$/.test(bankCode) || input.confirmOwnership !== true) {
        return json({ error: { code: "INVALID_BANK_DETAILS", message: "Verify the account and confirm that it belongs to you before saving." } }, 400);
      }
      const resolved = await paystackRequest(`/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`, "GET");
      const resolvedName = resolved.payload?.data?.account_name;
      if (!resolved.response.ok || !resolved.payload?.status || typeof resolvedName !== "string" || !resolvedName.trim()) {
        return json({ error: { code: "ACCOUNT_RESOLUTION_FAILED", message: "The bank account could not be verified. Check the details and try again." } }, 422);
      }
      const recipient = await paystackRequest("/transferrecipient", "POST", {
        type: "nuban", name: resolvedName.trim(), account_number: accountNumber,
        bank_code: bankCode, currency: "NGN", description: "Neighbourhood Help helper payout account",
      });
      const recipientData = recipient.payload?.data;
      const recipientCode = recipientData?.recipient_code;
      if (!recipient.response.ok || !recipient.payload?.status || typeof recipientCode !== "string") {
        return json({ error: { code: "PAYOUT_ACCOUNT_SAVE_FAILED", message: "Paystack could not save this bank account. No money has been moved." } }, 502);
      }
      const details = (recipientData?.details ?? {}) as Record<string, unknown>;
      const bankName = typeof details.bank_name === "string" ? details.bank_name : (typeof input.bankName === "string" ? input.bankName : "Bank account");
      const accountName = typeof details.account_name === "string" && details.account_name.trim() ? details.account_name.trim() : resolvedName.trim();
      const { error } = await admin!.from("helper_payout_accounts").upsert({
        helper_id: helperId, recipient_code: recipientCode, bank_code: bankCode,
        bank_name: bankName, account_name: accountName, account_number_last4: accountNumber.slice(-4),
        currency: "NGN", updated_at: new Date().toISOString(),
      }, { onConflict: "helper_id" });
      if (error) return json({ error: { code: "PAYOUT_ACCOUNT_SAVE_FAILED", message: "The verified account could not be saved. Please retry; no transfer was initiated." } }, 503);
      return json({ data: { saved: true, payout_account: { bank_name: bankName, account_name: accountName, account_number_last4: accountNumber.slice(-4), currency: "NGN" } } });
    }

    if (input.action === "withdraw") {
      if (!paystackSecret) throw new Error("PAYSTACK_NOT_CONFIGURED");
      const { data: reservation, error } = await admin!.rpc("reserve_helper_withdrawal", { p_helper_id: helperId });
      if (error || !reservation) {
        const message = error?.message ?? "";
        if (message.includes("PAYOUT_ACCOUNT_REQUIRED")) throw new Error("PAYOUT_ACCOUNT_REQUIRED");
        if (message.includes("NO_AVAILABLE_BALANCE")) throw new Error("NO_AVAILABLE_BALANCE");
        if (message.includes("APPROVED_HELPER_REQUIRED")) throw new Error("APPROVED_HELPER_REQUIRED");
        throw new Error("WITHDRAWAL_RESERVATION_FAILED");
      }
      const reference = String(reservation.provider_reference);
      const amountMinor = Number(reservation.amount_minor);
      const recipientCode = String(reservation.recipient_code);
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || !/^nhp_[a-f0-9]{32}$/.test(reference) || !recipientCode.startsWith("RCP_")) {
        throw new Error("WITHDRAWAL_RESERVATION_INVALID");
      }

      // First verify the same saved reference. Only a confirmed 404 allows a retry with that same reference.
      let verification = await paystackRequest(`/transfer/verify/${encodeURIComponent(reference)}`, "GET");
      if (verification.response.ok && verification.payload?.status && verification.payload.data) {
        const providerStatus = String(verification.payload.data.status ?? "pending");
        const code = typeof verification.payload.data.transfer_code === "string" ? verification.payload.data.transfer_code : null;
        const settled = await finalize(reference, code, transferStatus(providerStatus));
        return json({ data: { ...settled, message: transferMessage(providerStatus), reference } });
      }
      if (verification.response.status !== 404) {
        return json({ data: { status: "processing", amount_minor: amountMinor, currency: "NGN", reference,
          message: "Paystack is still checking this withdrawal. Your balance is reserved and the same reference will be reused. Do not submit another withdrawal." } }, 202);
      }

      let initiated: { response: Response; payload: PaystackPayload | null };
      try {
        initiated = await paystackRequest("/transfer", "POST", {
          source: "balance", amount: amountMinor, currency: "NGN", reference,
          recipient: recipientCode, reason: "Neighbourhood Help helper earnings withdrawal",
        });
      } catch {
        return json({ data: { status: "processing", amount_minor: amountMinor, currency: "NGN", reference,
          message: "Paystack did not return a clear response. Your balance remains reserved while we check this same transfer. Do not withdraw again." } }, 202);
      }

      if (!initiated.response.ok || !initiated.payload?.status || !initiated.payload.data) {
        if (initiated.response.status >= 500 || initiated.response.status === 429) {
          return json({ data: { status: "processing", amount_minor: amountMinor, currency: "NGN", reference,
            message: "Paystack is temporarily unavailable. Your balance remains reserved and this same transfer will be checked again." } }, 202);
        }
        await finalize(reference, null, "failed");
        return json({ error: { code: "TRANSFER_NOT_ACCEPTED", message: "Paystack could not accept this withdrawal. Your earnings are available again; check that transfers are enabled and the Paystack balance can cover the transfer and its fee." } }, 409);
      }

      const providerStatus = String(initiated.payload.data.status ?? "pending");
      const transferCode = typeof initiated.payload.data.transfer_code === "string" ? initiated.payload.data.transfer_code : null;
      const settled = await finalize(reference, transferCode, transferStatus(providerStatus));
      return json({ data: { ...settled, message: transferMessage(providerStatus), reference } }, providerStatus === "success" ? 200 : 202);
    }

    return json({ error: { code: "INVALID_ACTION", message: "Choose a valid payout action." } }, 400);
  } catch (error) {
    return errorResponse(error);
  }
});
