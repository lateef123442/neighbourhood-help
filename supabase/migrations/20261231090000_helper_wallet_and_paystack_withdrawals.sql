-- Helper wallet and Paystack bank withdrawals. Customer checkout/pricing is unchanged.
BEGIN;

CREATE TABLE IF NOT EXISTS public.helper_payout_accounts (
  helper_id uuid PRIMARY KEY REFERENCES public.helper_profiles(user_id) ON DELETE CASCADE,
  recipient_code text NOT NULL UNIQUE,
  bank_code text NOT NULL,
  bank_name text NOT NULL,
  account_name text NOT NULL,
  account_number_last4 text NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  currency character(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.helper_payout_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.helper_payout_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.helper_payout_accounts TO service_role;

CREATE TABLE IF NOT EXISTS public.helper_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  helper_id uuid NOT NULL REFERENCES public.helper_profiles(user_id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency character(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status public.payout_status NOT NULL DEFAULT 'processing',
  provider_reference text NOT NULL UNIQUE,
  transfer_code text,
  recipient_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS helper_withdrawals_helper_recent_idx
  ON public.helper_withdrawals(helper_id, created_at DESC);
CREATE INDEX IF NOT EXISTS helper_withdrawals_processing_idx
  ON public.helper_withdrawals(helper_id, status) WHERE status = 'processing'::public.payout_status;
ALTER TABLE public.helper_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.helper_withdrawals FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.helper_withdrawals TO service_role;

ALTER TABLE public.helper_payouts
  ADD COLUMN IF NOT EXISTS withdrawal_id uuid REFERENCES public.helper_withdrawals(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS helper_payouts_helper_status_idx
  ON public.helper_payouts(helper_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.helper_payout_transfer_events (
  provider_event_id text PRIMARY KEY,
  withdrawal_id uuid NOT NULL REFERENCES public.helper_withdrawals(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('transfer.success','transfer.failed','transfer.reversed')),
  payload_digest character(64) NOT NULL CHECK (payload_digest ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.helper_payout_transfer_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.helper_payout_transfer_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.helper_payout_transfer_events TO service_role;

-- Credit only after Paystack has verified the customer charge and the assigned job is complete.
-- The quote's explicit platform fee is respected when present; no new fee is invented.
CREATE OR REPLACE FUNCTION public.credit_helper_earning_after_customer_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_helper_id uuid;
  v_gross bigint;
  v_fee bigint := 0;
  v_currency text;
BEGIN
  IF NEW.status <> 'completed'::public.request_status OR NEW.payment_state <> 'paid' THEN
    RETURN NEW;
  END IF;

  SELECT pi.amount_minor, pg_catalog.btrim(pi.currency::text)
    INTO v_gross, v_currency
    FROM public.payment_intents pi
   WHERE pi.request_id = NEW.id
     AND pi.provider = 'paystack'
     AND pi.status = 'captured'::public.payment_status
   ORDER BY pi.paid_at DESC NULLS LAST, pi.created_at DESC
   LIMIT 1;
  IF NOT FOUND OR v_gross IS NULL OR v_gross <= 0 THEN RETURN NEW; END IF;

  SELECT a.helper_id INTO v_helper_id
    FROM public.assignments a
   WHERE a.request_id = NEW.id
     AND a.status = 'completed'::public.assignment_status
   ORDER BY a.assigned_at DESC
   LIMIT 1;
  IF v_helper_id IS NULL THEN RETURN NEW; END IF;

  SELECT sq.platform_fee_minor INTO v_fee
    FROM public.service_quotes sq
   WHERE sq.request_id = NEW.id
     AND sq.status = 'approved'
     AND sq.total_minor = v_gross
   ORDER BY sq.approved_at DESC NULLS LAST, sq.created_at DESC
   LIMIT 1;
  v_fee := COALESCE(v_fee, 0);
  IF v_fee < 0 OR v_fee > v_gross THEN
    RAISE EXCEPTION 'INVALID_HELPER_PAYOUT_FEE';
  END IF;

  INSERT INTO public.helper_payouts(
    helper_id, request_id, gross_minor, fee_minor, net_minor, currency, status
  ) VALUES (
    v_helper_id, NEW.id, v_gross, v_fee, v_gross - v_fee, v_currency, 'pending'::public.payout_status
  ) ON CONFLICT (request_id) DO NOTHING;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.credit_helper_earning_after_customer_payment() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_helper_earning_after_customer_payment() TO service_role;
DROP TRIGGER IF EXISTS service_requests_credit_helper_earning ON public.service_requests;
CREATE TRIGGER service_requests_credit_helper_earning
AFTER UPDATE OF payment_state ON public.service_requests
FOR EACH ROW
WHEN (OLD.payment_state IS DISTINCT FROM NEW.payment_state AND NEW.payment_state = 'paid' AND NEW.status = 'completed')
EXECUTE FUNCTION public.credit_helper_earning_after_customer_payment();

CREATE OR REPLACE FUNCTION public.get_helper_payout_wallet(p_helper_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_total bigint;
  v_available bigint;
  v_processing bigint;
  v_withdrawn bigint;
  v_account jsonb;
  v_earnings jsonb;
  v_withdrawals jsonb;
BEGIN
  IF p_helper_id IS NULL THEN RAISE EXCEPTION 'INVALID_HELPER_ID'; END IF;
  SELECT COALESCE(pg_catalog.sum(hp.net_minor) FILTER (WHERE hp.status IN ('pending'::public.payout_status,'processing'::public.payout_status,'paid'::public.payout_status)),0),
         COALESCE(pg_catalog.sum(hp.net_minor) FILTER (WHERE hp.status='pending'::public.payout_status),0),
         COALESCE(pg_catalog.sum(hp.net_minor) FILTER (WHERE hp.status='processing'::public.payout_status),0),
         COALESCE(pg_catalog.sum(hp.net_minor) FILTER (WHERE hp.status='paid'::public.payout_status),0)
    INTO v_total, v_available, v_processing, v_withdrawn
    FROM public.helper_payouts hp WHERE hp.helper_id=p_helper_id;

  SELECT CASE WHEN hpa.helper_id IS NULL THEN NULL ELSE pg_catalog.jsonb_build_object(
      'bank_name',hpa.bank_name,'account_name',hpa.account_name,
      'account_number_last4',hpa.account_number_last4,'currency',pg_catalog.btrim(hpa.currency::text)
    ) END INTO v_account
    FROM (SELECT p_helper_id AS helper_id) owner
    LEFT JOIN public.helper_payout_accounts hpa ON hpa.helper_id=owner.helper_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(item ORDER BY item->>'created_at' DESC),'[]'::jsonb) INTO v_earnings
    FROM (SELECT pg_catalog.jsonb_build_object(
      'request_id',hp.request_id,'gross_minor',hp.gross_minor,'fee_minor',hp.fee_minor,
      'net_minor',hp.net_minor,'currency',pg_catalog.btrim(hp.currency::text),
      'status',hp.status::text,'created_at',hp.created_at
    ) AS item FROM public.helper_payouts hp WHERE hp.helper_id=p_helper_id
      ORDER BY hp.created_at DESC LIMIT 10) recent;

  SELECT COALESCE(pg_catalog.jsonb_agg(item ORDER BY item->>'created_at' DESC),'[]'::jsonb) INTO v_withdrawals
    FROM (SELECT pg_catalog.jsonb_build_object(
      'id',hw.id,'amount_minor',hw.amount_minor,'currency',pg_catalog.btrim(hw.currency::text),
      'status',hw.status::text,'provider_reference',hw.provider_reference,
      'created_at',hw.created_at,'updated_at',hw.updated_at,'paid_at',hw.paid_at
    ) AS item FROM public.helper_withdrawals hw WHERE hw.helper_id=p_helper_id
      ORDER BY hw.created_at DESC LIMIT 10) recent;

  RETURN pg_catalog.jsonb_build_object(
    'total_earned_minor',v_total,'available_minor',v_available,
    'pending_withdrawal_minor',v_processing,'withdrawn_minor',v_withdrawn,
    'currency','NGN','payout_account',v_account,
    'recent_earnings',v_earnings,'recent_withdrawals',v_withdrawals
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_helper_withdrawal(p_helper_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_profile public.helper_profiles%ROWTYPE;
  v_account public.helper_payout_accounts%ROWTYPE;
  v_existing public.helper_withdrawals%ROWTYPE;
  v_withdrawal public.helper_withdrawals%ROWTYPE;
  v_amount bigint;
  v_rows integer;
BEGIN
  IF p_helper_id IS NULL THEN RAISE EXCEPTION 'INVALID_HELPER_ID'; END IF;
  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id=p_helper_id FOR UPDATE;
  IF NOT FOUND OR v_profile.approval_state <> 'approved'::public.helper_approval_state THEN
    RAISE EXCEPTION 'APPROVED_HELPER_REQUIRED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_helper_id AND u.status='active'::public.account_status AND u.deleted_at IS NULL
      AND r.role='helper'::public.app_role) THEN RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.helper_withdrawals
   WHERE helper_id=p_helper_id AND status='processing'::public.payout_status
   ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object('withdrawal_id',v_existing.id,'amount_minor',v_existing.amount_minor,
      'currency',pg_catalog.btrim(v_existing.currency::text),'provider_reference',v_existing.provider_reference,
      'recipient_code',v_existing.recipient_code,'transfer_code',v_existing.transfer_code,'status','processing','existing',true);
  END IF;

  SELECT * INTO v_account FROM public.helper_payout_accounts WHERE helper_id=p_helper_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYOUT_ACCOUNT_REQUIRED'; END IF;
  PERFORM 1 FROM public.helper_payouts WHERE helper_id=p_helper_id AND status='pending'::public.payout_status FOR UPDATE;
  SELECT COALESCE(pg_catalog.sum(net_minor),0)::bigint INTO v_amount FROM public.helper_payouts
   WHERE helper_id=p_helper_id AND status='pending'::public.payout_status;
  IF v_amount <= 0 THEN RAISE EXCEPTION 'NO_AVAILABLE_BALANCE'; END IF;

  INSERT INTO public.helper_withdrawals(helper_id,amount_minor,currency,status,provider_reference,recipient_code)
  VALUES(p_helper_id,v_amount,'NGN','processing'::public.payout_status,
    'nhp_' || pg_catalog.replace(gen_random_uuid()::text,'-',''),v_account.recipient_code)
  RETURNING * INTO v_withdrawal;

  UPDATE public.helper_payouts SET status='processing'::public.payout_status,
    withdrawal_id=v_withdrawal.id,updated_at=pg_catalog.now()
   WHERE helper_id=p_helper_id AND status='pending'::public.payout_status;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RAISE EXCEPTION 'NO_AVAILABLE_BALANCE'; END IF;

  RETURN pg_catalog.jsonb_build_object('withdrawal_id',v_withdrawal.id,'amount_minor',v_amount,
    'currency','NGN','provider_reference',v_withdrawal.provider_reference,
    'recipient_code',v_account.recipient_code,'transfer_code',NULL,'status','processing','existing',false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_helper_withdrawal(
  p_provider_reference text, p_transfer_code text, p_provider_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_withdrawal public.helper_withdrawals%ROWTYPE;
  v_status text := pg_catalog.lower(COALESCE(p_provider_status,''));
BEGIN
  SELECT * INTO v_withdrawal FROM public.helper_withdrawals
   WHERE provider_reference=p_provider_reference FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HELPER_WITHDRAWAL_NOT_FOUND'; END IF;

  IF v_status='success' THEN
    UPDATE public.helper_withdrawals SET status='paid'::public.payout_status,
      transfer_code=COALESCE(p_transfer_code,transfer_code),paid_at=COALESCE(paid_at,pg_catalog.now()),updated_at=pg_catalog.now()
     WHERE id=v_withdrawal.id;
    UPDATE public.helper_payouts SET status='paid'::public.payout_status,updated_at=pg_catalog.now()
     WHERE withdrawal_id=v_withdrawal.id;
  ELSIF v_status='reversed' THEN
    UPDATE public.helper_withdrawals SET status='reversed'::public.payout_status,
      transfer_code=COALESCE(p_transfer_code,transfer_code),updated_at=pg_catalog.now() WHERE id=v_withdrawal.id;
    UPDATE public.helper_payouts SET status='pending'::public.payout_status,withdrawal_id=NULL,updated_at=pg_catalog.now()
     WHERE withdrawal_id=v_withdrawal.id;
  ELSIF v_status IN ('failed','abandoned','blocked','rejected') THEN
    UPDATE public.helper_withdrawals SET status='failed'::public.payout_status,
      transfer_code=COALESCE(p_transfer_code,transfer_code),updated_at=pg_catalog.now() WHERE id=v_withdrawal.id;
    UPDATE public.helper_payouts SET status='pending'::public.payout_status,withdrawal_id=NULL,updated_at=pg_catalog.now()
     WHERE withdrawal_id=v_withdrawal.id;
  ELSE
    UPDATE public.helper_withdrawals SET status='processing'::public.payout_status,
      transfer_code=COALESCE(p_transfer_code,transfer_code),updated_at=pg_catalog.now() WHERE id=v_withdrawal.id;
  END IF;

  RETURN pg_catalog.jsonb_build_object('withdrawal_id',v_withdrawal.id,
    'status',CASE WHEN v_status='success' THEN 'paid' WHEN v_status='reversed' THEN 'reversed'
      WHEN v_status IN ('failed','abandoned','blocked','rejected') THEN 'failed' ELSE 'processing' END,
    'amount_minor',v_withdrawal.amount_minor,'provider_reference',v_withdrawal.provider_reference);
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_helper_transfer_event(
  p_provider_event_id text, p_provider_reference text, p_event_type text,
  p_payload_digest text, p_transfer_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_withdrawal public.helper_withdrawals%ROWTYPE;
  v_inserted integer;
  v_status text;
BEGIN
  IF p_event_type NOT IN ('transfer.success','transfer.failed','transfer.reversed')
     OR p_provider_event_id IS NULL OR pg_catalog.length(p_provider_event_id) NOT BETWEEN 1 AND 255
     OR p_provider_reference IS NULL OR pg_catalog.length(p_provider_reference) NOT BETWEEN 16 AND 50
     OR p_payload_digest IS NULL OR p_payload_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'INVALID_TRANSFER_EVENT';
  END IF;
  SELECT * INTO v_withdrawal FROM public.helper_withdrawals
   WHERE provider_reference=p_provider_reference FOR UPDATE;
  IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('status','ignored','reason','withdrawal_not_found'); END IF;

  INSERT INTO public.helper_payout_transfer_events(provider_event_id,withdrawal_id,event_type,payload_digest)
  VALUES(p_provider_event_id,v_withdrawal.id,p_event_type,p_payload_digest)
  ON CONFLICT (provider_event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted=0 THEN RETURN pg_catalog.jsonb_build_object('status','duplicate','withdrawal_id',v_withdrawal.id); END IF;

  v_status := CASE p_event_type WHEN 'transfer.success' THEN 'success'
    WHEN 'transfer.reversed' THEN 'reversed' ELSE 'failed' END;
  RETURN public.finalize_helper_withdrawal(p_provider_reference,p_transfer_code,v_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_helper_payout_wallet(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_helper_withdrawal(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_helper_withdrawal(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_helper_transfer_event(text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_helper_payout_wallet(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_helper_withdrawal(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_helper_withdrawal(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_helper_transfer_event(text,text,text,text,text) TO service_role;

COMMIT;
