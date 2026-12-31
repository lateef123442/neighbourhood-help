import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const migration = read("supabase/migrations/20261231090000_helper_wallet_and_paystack_withdrawals.sql");
const payouts = read("supabase/functions/neighbourhood-help-helper-payouts/index.ts");
const payments = read("supabase/functions/neighbourhood-help-payments/index.ts");
const api = read("src/native/api.ts");
const app = read("App.tsx");

test("helper earnings are credited only after a completed request is marked paid", () => {
  assert.match(migration, /NEW\.payment_state = 'paid'/);
  assert.match(migration, /NEW\.status = 'completed'/);
  assert.match(migration, /pi\.status = 'captured'::public\.payment_status/);
  assert.match(migration, /a\.status = 'completed'::public\.assignment_status/);
  assert.match(migration, /ON CONFLICT \(request_id\) DO NOTHING/);
});

test("bank recipient and withdrawal data are backend-only", () => {
  assert.match(migration, /helper_payout_accounts ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.helper_payout_accounts FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /helper_withdrawals ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.helper_withdrawals FROM PUBLIC, anon, authenticated/);
  assert.match(payouts, /account_number_last4/);
  assert.doesNotMatch(payouts, /\.from\("helper_payout_accounts"\)\.select\("account_number/);
});

test("withdrawals reserve pending earnings and use a stable Paystack reference", () => {
  assert.match(migration, /reserve_helper_withdrawal/);
  assert.match(migration, /status='processing'::public\.payout_status/);
  assert.match(migration, /'nhp_' \|\| pg_catalog\.replace\(gen_random_uuid\(\)::text,'-',''\)/);
  assert.match(payouts, /transfer\/verify/);
  assert.match(payouts, /recipient: recipientCode/);
  assert.match(payouts, /source: "balance"/);
});

test("terminal transfer events are signed, deduplicated and reconcile the wallet", () => {
  assert.match(payments, /record_helper_transfer_event/);
  assert.match(payments, /transfer\.success/);
  assert.match(payments, /transfer\.failed/);
  assert.match(payments, /transfer\.reversed/);
  assert.match(migration, /provider_event_id text PRIMARY KEY/);
  assert.match(migration, /withdrawal_id=v_withdrawal\.id/);
});

test("mobile helper earnings screen exposes available balance and secure withdrawal actions", () => {
  assert.match(api, /getHelperPayoutWallet/);
  assert.match(api, /saveHelperPayoutBankAccount/);
  assert.match(api, /withdrawHelperPayout/);
  assert.match(app, /AVAILABLE TO WITHDRAW/);
  assert.match(app, /Withdraw \$\{money\(wallet\.available_minor/);
  assert.match(app, /Verify account name/);
});
