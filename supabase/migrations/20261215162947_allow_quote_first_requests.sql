-- Allow quote-first services to be submitted without a customer opening amount.
-- Any amount provided by the customer is still validated and stored as NGN minor units.
-- Assignment remains protected by the existing agreed-price trigger.

CREATE OR REPLACE FUNCTION public.create_customer_service_request(p_customer_id uuid, p_service_id text, p_area_name text, p_description text, p_address text, p_preferred_window text, p_scheduled_at timestamp with time zone, p_idempotency_key text, p_customer_budget_minor bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_account_status public.account_status;
  v_has_customer_role boolean;
  v_service_name text;
  v_service_id text;
  v_area_id uuid;
  v_area_name text;
  v_description text;
  v_digest text;
  v_request_material jsonb;
  v_existing public.idempotency_keys%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_body jsonb;
BEGIN
  IF p_customer_id IS NULL
     OR p_service_id IS NULL OR length(trim(p_service_id)) < 1 OR length(trim(p_service_id)) > 64
     OR p_area_name IS NULL OR length(trim(p_area_name)) < 1 OR length(trim(p_area_name)) > 80
     OR p_address IS NULL OR length(trim(p_address)) < 5 OR length(trim(p_address)) > 300
     OR p_preferred_window IS NULL OR length(trim(p_preferred_window)) < 1 OR length(trim(p_preferred_window)) > 120
     OR p_description IS NULL OR length(trim(p_description)) > 2000
     OR p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 12 OR length(trim(p_idempotency_key)) > 128
     OR (p_customer_budget_minor IS NOT NULL AND (p_customer_budget_minor < 10000 OR p_customer_budget_minor > 100000000000))
  THEN
    RAISE EXCEPTION 'INVALID_REQUEST_INPUT';
  END IF;

  IF p_scheduled_at IS NOT NULL AND p_scheduled_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SCHEDULED_TIME';
  END IF;

  SELECT u.status
    INTO v_account_status
    FROM public.users AS u
   WHERE u.id = p_customer_id
     AND u.deleted_at IS NULL;

  IF NOT FOUND OR v_account_status <> 'active'::public.account_status THEN
    RAISE EXCEPTION 'ACTIVE_CUSTOMER_ACCOUNT_REQUIRED';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles AS r
     WHERE r.user_id = p_customer_id
       AND r.role = 'customer'::public.app_role
  ) INTO v_has_customer_role;

  IF NOT v_has_customer_role THEN
    RAISE EXCEPTION 'CUSTOMER_ROLE_REQUIRED';
  END IF;

  SELECT s.id, s.name, a.id, a.name
    INTO v_service_id, v_service_name, v_area_id, v_area_name
    FROM public.services AS s
    CROSS JOIN public.areas AS a
   WHERE s.id = trim(p_service_id)
     AND s.active = true
     AND lower(a.name) = lower(trim(p_area_name))
     AND a.active = true
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_SERVICE_OR_AREA';
  END IF;

  v_description := coalesce(nullif(trim(p_description), ''), v_service_name);
  v_request_material := pg_catalog.jsonb_build_object(
    'serviceId', v_service_id,
    'description', v_description,
    'area', v_area_name,
    'address', trim(p_address),
    'preferredWindow', trim(p_preferred_window),
    'scheduledAt', p_scheduled_at,
    'customerBudgetMinor', p_customer_budget_minor
  );
  v_digest := pg_catalog.md5(v_request_material::text)
              || pg_catalog.md5('neighbourhood-help:' || v_request_material::text);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_customer_id::text || ':POST:/v1/requests:' || trim(p_idempotency_key),
      0
    )
  );

  DELETE FROM public.idempotency_keys
   WHERE actor_id = p_customer_id
     AND route_key = 'POST:/v1/requests'
     AND idempotency_key = trim(p_idempotency_key)
     AND expires_at <= now();

  SELECT *
    INTO v_existing
    FROM public.idempotency_keys
   WHERE actor_id = p_customer_id
     AND route_key = 'POST:/v1/requests'
     AND idempotency_key = trim(p_idempotency_key)
   FOR UPDATE;

  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED';
    END IF;
    IF v_existing.response_body IS NULL THEN
      RAISE EXCEPTION 'REQUEST_IN_PROGRESS';
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'body', v_existing.response_body,
      'status', coalesce(v_existing.response_status, 201),
      'replay', true
    );
  END IF;

  INSERT INTO public.idempotency_keys (
    actor_id, route_key, idempotency_key, request_digest, expires_at
  ) VALUES (
    p_customer_id, 'POST:/v1/requests', trim(p_idempotency_key), v_digest,
    now() + interval '24 hours'
  );

  INSERT INTO public.service_requests (
    customer_id, service_id, area_id, task_title, description,
    address_snapshot, preferred_window, scheduled_at, status, customer_budget_minor
  ) VALUES (
    p_customer_id, v_service_id, v_area_id,
    left(v_description, 54), v_description,
    pg_catalog.jsonb_build_object('address', trim(p_address), 'area', v_area_name),
    trim(p_preferred_window), p_scheduled_at, 'matching'::public.request_status, p_customer_budget_minor
  )
  RETURNING * INTO v_request;

  INSERT INTO public.request_status_events (
    request_id, from_status, to_status, actor_id, reason_code
  ) VALUES (
    v_request.id, NULL, 'matching'::public.request_status,
    p_customer_id, 'customer_request_created'
  );

  INSERT INTO public.audit_events (
    actor_id, action, resource_type, resource_id, reason_code
  ) VALUES (
    p_customer_id, 'request.created', 'service_request',
    v_request.id, 'customer_submission'
  );

  INSERT INTO public.outbox_events (
    event_type, aggregate_type, aggregate_id, payload
  ) VALUES (
    'request.created', 'service_request', v_request.id,
    pg_catalog.jsonb_build_object(
      'requestId', v_request.id,
      'customerId', p_customer_id,
      'serviceId', v_service_id,
      'areaId', v_area_id
    )
  );

  v_body := pg_catalog.jsonb_build_object(
    'data', pg_catalog.jsonb_build_object(
      'id', v_request.id,
      'service_id', v_request.service_id,
      'service_name', v_service_name,
      'area_id', v_request.area_id,
      'area', v_area_name,
      'task_title', v_request.task_title,
      'description', v_request.description,
      'address_snapshot', v_request.address_snapshot,
      'preferred_window', v_request.preferred_window,
      'scheduled_at', v_request.scheduled_at,
      'status', v_request.status,
      'customer_budget_minor', v_request.customer_budget_minor,
      'agreed_price_minor', v_request.agreed_price_minor,
      'agreed_currency', v_request.agreed_currency,
      'created_at', v_request.created_at
    )
  );

  UPDATE public.idempotency_keys
     SET response_body = v_body, response_status = 201
   WHERE actor_id = p_customer_id
     AND route_key = 'POST:/v1/requests'
     AND idempotency_key = trim(p_idempotency_key);

  RETURN pg_catalog.jsonb_build_object('body', v_body, 'status', 201, 'replay', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_customer_service_request(uuid, text, text, text, text, text, timestamp with time zone, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_service_request(uuid, text, text, text, text, text, timestamp with time zone, text, bigint) TO service_role;
