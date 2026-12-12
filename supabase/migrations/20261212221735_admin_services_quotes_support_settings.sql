-- Migration 0024: operations administration, service pricing and customer-approved quotes.
BEGIN;

ALTER TABLE public.service_pricing
  ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.service_requests(id) ON DELETE CASCADE;

-- One active catalogue price per service and one active approved quote price per request.
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY service_id ORDER BY updated_at DESC, created_at DESC, id) AS position
  FROM public.service_pricing WHERE active = true AND request_id IS NULL
)
UPDATE public.service_pricing p SET active = false, updated_at = now()
FROM ranked r WHERE p.id = r.id AND r.position > 1;
CREATE UNIQUE INDEX IF NOT EXISTS service_pricing_one_active_global_idx
  ON public.service_pricing(service_id) WHERE active = true AND request_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS service_pricing_one_active_request_idx
  ON public.service_pricing(request_id) WHERE active = true AND request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.service_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  scope_description text NOT NULL CHECK (length(btrim(scope_description)) BETWEEN 10 AND 3000),
  labour_minor bigint NOT NULL DEFAULT 0 CHECK (labour_minor >= 0),
  materials_minor bigint NOT NULL DEFAULT 0 CHECK (materials_minor >= 0),
  transport_minor bigint NOT NULL DEFAULT 0 CHECK (transport_minor >= 0),
  platform_fee_minor bigint NOT NULL DEFAULT 0 CHECK (platform_fee_minor >= 0),
  total_minor bigint GENERATED ALWAYS AS (labour_minor + materials_minor + transport_minor + platform_fee_minor) STORED,
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'pending_customer_approval'
    CHECK (status IN ('pending_customer_approval','approved','rejected','expired','cancelled')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  pricing_id uuid REFERENCES public.service_pricing(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (total_minor > 0)
);
CREATE INDEX IF NOT EXISTS service_quotes_customer_recent_idx ON public.service_quotes(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_quotes_request_recent_idx ON public.service_quotes(request_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS service_quotes_one_pending_per_request_idx
  ON public.service_quotes(request_id) WHERE status = 'pending_customer_approval';

CREATE TABLE IF NOT EXISTS public.app_settings (
  setting_key text PRIMARY KEY CHECK (length(setting_key) BETWEEN 1 AND 80),
  setting_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.app_settings(setting_key, setting_value)
VALUES ('support_contact', jsonb_build_object('phone_e164', NULL))
ON CONFLICT (setting_key) DO NOTHING;

ALTER TABLE public.service_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_quotes, public.app_settings FROM anon, authenticated;
GRANT ALL ON public.service_quotes, public.app_settings TO service_role;

CREATE OR REPLACE FUNCTION public.admin_save_service(
  p_actor_id uuid, p_id text, p_name text, p_description text, p_icon text, p_active boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_row public.services%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL
      AND u.deleted_at IS NULL AND r.role='operations_admin'::public.app_role) THEN RAISE EXCEPTION 'ADMIN_ACCESS_REQUIRED'; END IF;
  IF p_id IS NULL OR p_id !~ '^[a-z0-9][a-z0-9_-]{1,39}$' OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 80
    OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 500
    OR p_icon IS NULL OR length(btrim(p_icon)) NOT BETWEEN 1 AND 80 OR p_active IS NULL THEN RAISE EXCEPTION 'INVALID_SERVICE_INPUT'; END IF;
  INSERT INTO public.services(id,name,description,icon,active,updated_at)
  VALUES(p_id,btrim(p_name),btrim(p_description),btrim(p_icon),p_active,now())
  ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,icon=EXCLUDED.icon,active=EXCLUDED.active,updated_at=now()
  RETURNING * INTO v_row;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  VALUES(p_actor_id,'catalogue.service_saved','service',NULL,'admin_catalogue_change',jsonb_build_object('service_id',v_row.id,'active',v_row.active));
  RETURN jsonb_build_object('id',v_row.id,'name',v_row.name,'description',v_row.description,'icon',v_row.icon,'active',v_row.active);
END; $fn$;

CREATE OR REPLACE FUNCTION public.admin_save_area(
  p_actor_id uuid, p_area_id uuid, p_name text, p_parent_area_id uuid, p_active boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_row public.areas%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL
      AND u.deleted_at IS NULL AND r.role='operations_admin'::public.app_role) THEN RAISE EXCEPTION 'ADMIN_ACCESS_REQUIRED'; END IF;
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 80 OR p_active IS NULL THEN RAISE EXCEPTION 'INVALID_AREA_INPUT'; END IF;
  IF p_area_id IS NULL THEN
    INSERT INTO public.areas(name,parent_area_id,active) VALUES(btrim(p_name),p_parent_area_id,p_active) RETURNING * INTO v_row;
  ELSE
    UPDATE public.areas SET name=btrim(p_name),parent_area_id=p_parent_area_id,active=p_active
      WHERE id=p_area_id RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'AREA_NOT_FOUND'; END IF;
  END IF;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  VALUES(p_actor_id,'catalogue.area_saved','area',v_row.id,'admin_catalogue_change',jsonb_build_object('name',v_row.name,'active',v_row.active));
  RETURN jsonb_build_object('id',v_row.id,'name',v_row.name,'parent_area_id',v_row.parent_area_id,'active',v_row.active);
END; $fn$;

CREATE OR REPLACE FUNCTION public.admin_set_fixed_price(
  p_actor_id uuid, p_service_id text, p_amount_minor bigint, p_currency text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_price public.service_pricing%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL
      AND u.deleted_at IS NULL AND r.role='operations_admin'::public.app_role) THEN RAISE EXCEPTION 'ADMIN_ACCESS_REQUIRED'; END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
    OR NOT EXISTS (SELECT 1 FROM public.services WHERE id=p_service_id AND active=true) THEN RAISE EXCEPTION 'INVALID_SERVICE_PRICE'; END IF;
  UPDATE public.service_pricing SET active=false,updated_at=now()
    WHERE service_id=p_service_id AND active=true AND request_id IS NULL;
  INSERT INTO public.service_pricing(service_id,amount_minor,currency,active,request_id)
    VALUES(p_service_id,p_amount_minor,p_currency,true,NULL) RETURNING * INTO v_price;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
    VALUES(p_actor_id,'catalogue.fixed_price_saved','service',NULL,'admin_price_change',jsonb_build_object('service_id',p_service_id,'amount_minor',p_amount_minor,'currency',p_currency));
  RETURN jsonb_build_object('id',v_price.id,'service_id',v_price.service_id,'amount_minor',v_price.amount_minor,'currency',btrim(v_price.currency::text),'active',v_price.active);
END; $fn$;

CREATE OR REPLACE FUNCTION public.admin_clear_fixed_price(p_actor_id uuid, p_service_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_count integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL
      AND u.deleted_at IS NULL AND r.role='operations_admin'::public.app_role) THEN RAISE EXCEPTION 'ADMIN_ACCESS_REQUIRED'; END IF;
  UPDATE public.service_pricing SET active=false,updated_at=now() WHERE service_id=p_service_id AND active=true AND request_id IS NULL;
  GET DIAGNOSTICS v_count=ROW_COUNT;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
    VALUES(p_actor_id,'catalogue.fixed_price_cleared','service',NULL,'admin_price_change',jsonb_build_object('service_id',p_service_id,'rows_changed',v_count));
  RETURN jsonb_build_object('service_id',p_service_id,'deactivated',v_count);
END; $fn$;

CREATE OR REPLACE FUNCTION public.admin_set_support_phone(p_actor_id uuid, p_phone_e164 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL
      AND u.deleted_at IS NULL AND r.role='operations_admin'::public.app_role) THEN RAISE EXCEPTION 'ADMIN_ACCESS_REQUIRED'; END IF;
  IF p_phone_e164 IS NOT NULL AND p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'INVALID_SUPPORT_PHONE'; END IF;
  INSERT INTO public.app_settings(setting_key,setting_value,updated_by,updated_at)
    VALUES('support_contact',jsonb_build_object('phone_e164',p_phone_e164),p_actor_id,now())
    ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_by=EXCLUDED.updated_by,updated_at=now();
  INSERT INTO public.audit_events(actor_id,action,resource_type,reason_code,metadata)
    VALUES(p_actor_id,'settings.support_phone_updated','app_setting','admin_setting_change',jsonb_build_object('configured',p_phone_e164 IS NOT NULL));
  RETURN jsonb_build_object('configured',p_phone_e164 IS NOT NULL);
END; $fn$;

CREATE OR REPLACE FUNCTION public.admin_create_service_quote(
  p_actor_id uuid, p_request_id uuid, p_scope_description text,
  p_labour_minor bigint, p_materials_minor bigint, p_transport_minor bigint,
  p_platform_fee_minor bigint, p_currency text, p_expires_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_request public.service_requests%ROWTYPE; v_quote public.service_quotes%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL
      AND u.deleted_at IS NULL AND r.role='operations_admin'::public.app_role) THEN RAISE EXCEPTION 'ADMIN_ACCESS_REQUIRED'; END IF;
  IF p_scope_description IS NULL OR length(btrim(p_scope_description)) NOT BETWEEN 10 AND 3000
    OR COALESCE(p_labour_minor,-1)<0 OR COALESCE(p_materials_minor,-1)<0 OR COALESCE(p_transport_minor,-1)<0 OR COALESCE(p_platform_fee_minor,-1)<0
    OR COALESCE(p_labour_minor,0)+COALESCE(p_materials_minor,0)+COALESCE(p_transport_minor,0)+COALESCE(p_platform_fee_minor,0)<=0
    OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
    OR p_expires_at IS NULL OR p_expires_at < now()+interval '5 minutes' OR p_expires_at > now()+interval '7 days' THEN RAISE EXCEPTION 'INVALID_SERVICE_QUOTE'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status OR v_request.payment_state <> 'unpaid' THEN RAISE EXCEPTION 'REQUEST_NOT_QUOTABLE'; END IF;
  UPDATE public.service_quotes SET status='expired',updated_at=now()
    WHERE request_id=p_request_id AND status='pending_customer_approval';
  INSERT INTO public.service_quotes(request_id,customer_id,created_by,scope_description,labour_minor,materials_minor,transport_minor,platform_fee_minor,currency,status,expires_at)
    VALUES(p_request_id,v_request.customer_id,p_actor_id,btrim(p_scope_description),p_labour_minor,p_materials_minor,p_transport_minor,p_platform_fee_minor,p_currency,'pending_customer_approval',p_expires_at)
    RETURNING * INTO v_quote;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
    VALUES(p_actor_id,'service.quote_created','service_quote',v_quote.id,'admin_quote_issued',jsonb_build_object('request_id',p_request_id,'total_minor',v_quote.total_minor,'currency',p_currency));
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
    VALUES('service.quote_created','service_request',p_request_id,jsonb_build_object('requestId',p_request_id,'quoteId',v_quote.id,'customerId',v_quote.customer_id));
  RETURN jsonb_build_object('id',v_quote.id,'request_id',v_quote.request_id,'customer_id',v_quote.customer_id,'scope_description',v_quote.scope_description,
    'labour_minor',v_quote.labour_minor,'materials_minor',v_quote.materials_minor,'transport_minor',v_quote.transport_minor,'platform_fee_minor',v_quote.platform_fee_minor,
    'total_minor',v_quote.total_minor,'currency',btrim(v_quote.currency::text),'status',v_quote.status,'expires_at',v_quote.expires_at);
END; $fn$;

CREATE OR REPLACE FUNCTION public.customer_respond_service_quote(p_customer_id uuid, p_quote_id uuid, p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_quote public.service_quotes%ROWTYPE; v_request public.service_requests%ROWTYPE; v_price public.service_pricing%ROWTYPE;
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'INVALID_QUOTE_DECISION'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_customer_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL AND u.deleted_at IS NULL
      AND r.role='customer'::public.app_role) THEN RAISE EXCEPTION 'CUSTOMER_ACCESS_REQUIRED'; END IF;
  SELECT * INTO v_quote FROM public.service_quotes WHERE id=p_quote_id AND customer_id=p_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_QUOTE_NOT_FOUND'; END IF;
  IF v_quote.status <> 'pending_customer_approval' THEN RAISE EXCEPTION 'SERVICE_QUOTE_NOT_PENDING'; END IF;
  IF v_quote.expires_at <= now() THEN UPDATE public.service_quotes SET status='expired',updated_at=now() WHERE id=v_quote.id; RAISE EXCEPTION 'SERVICE_QUOTE_EXPIRED'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id=v_quote.request_id AND customer_id=p_customer_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status OR v_request.payment_state <> 'unpaid' THEN RAISE EXCEPTION 'REQUEST_NOT_PAYABLE'; END IF;
  IF p_decision='rejected' THEN
    UPDATE public.service_quotes SET status='rejected',rejected_at=now(),updated_at=now() WHERE id=v_quote.id RETURNING * INTO v_quote;
  ELSE
    UPDATE public.service_pricing SET active=false,updated_at=now() WHERE request_id=v_request.id AND active=true;
    INSERT INTO public.service_pricing(service_id,request_id,amount_minor,currency,active)
      VALUES(v_request.service_id,v_request.id,v_quote.total_minor,v_quote.currency,true) RETURNING * INTO v_price;
    UPDATE public.service_quotes SET status='approved',pricing_id=v_price.id,approved_at=now(),updated_at=now() WHERE id=v_quote.id RETURNING * INTO v_quote;
  END IF;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
    VALUES(p_customer_id,'service.quote_'||p_decision,'service_quote',v_quote.id,'customer_quote_decision',jsonb_build_object('request_id',v_quote.request_id,'decision',p_decision));
  RETURN jsonb_build_object('id',v_quote.id,'request_id',v_quote.request_id,'status',v_quote.status,'pricing_id',v_quote.pricing_id,
    'total_minor',v_quote.total_minor,'currency',btrim(v_quote.currency::text),'approved_at',v_quote.approved_at);
END; $fn$;

CREATE OR REPLACE FUNCTION public.admin_close_support_case(p_actor_id uuid, p_case_id uuid, p_resolved boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_case public.support_cases%ROWTYPE; v_allowed boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=p_actor_id AND u.status='active'::public.account_status AND u.email_verified_at IS NOT NULL AND u.deleted_at IS NULL
      AND r.role IN ('operations_admin'::public.app_role,'support_agent'::public.app_role)) INTO v_allowed;
  IF NOT v_allowed THEN RAISE EXCEPTION 'SUPPORT_ACCESS_REQUIRED'; END IF;
  SELECT * INTO v_case FROM public.support_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPORT_CASE_NOT_FOUND'; END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_actor_id AND role='support_agent'::public.app_role)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_actor_id AND role='operations_admin'::public.app_role)
    AND v_case.assigned_agent_id IS NOT NULL AND v_case.assigned_agent_id <> p_actor_id THEN RAISE EXCEPTION 'SUPPORT_CASE_ASSIGNED_TO_OTHER_AGENT'; END IF;
  UPDATE public.support_cases SET assigned_agent_id=COALESCE(assigned_agent_id,p_actor_id),
    status=CASE WHEN p_resolved THEN 'resolved'::public.support_case_status ELSE 'closed'::public.support_case_status END,updated_at=now()
    WHERE id=p_case_id RETURNING * INTO v_case;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
    VALUES(p_actor_id,'support.case_closed','support_case',p_case_id,CASE WHEN p_resolved THEN 'support_resolved' ELSE 'support_closed' END);
  RETURN jsonb_build_object('id',v_case.id,'status',v_case.status,'assigned_agent_id',v_case.assigned_agent_id,'updated_at',v_case.updated_at);
END; $fn$;

REVOKE ALL ON FUNCTION public.admin_save_service(uuid,text,text,text,text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_save_area(uuid,uuid,text,uuid,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_fixed_price(uuid,text,bigint,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_clear_fixed_price(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_support_phone(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_service_quote(uuid,uuid,text,bigint,bigint,bigint,bigint,text,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_respond_service_quote(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_close_support_case(uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_save_service(uuid,text,text,text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_area(uuid,uuid,text,uuid,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_fixed_price(uuid,text,bigint,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_clear_fixed_price(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_support_phone(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_service_quote(uuid,uuid,text,bigint,bigint,bigint,bigint,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_respond_service_quote(uuid,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_close_support_case(uuid,uuid,boolean) TO service_role;

COMMIT;
