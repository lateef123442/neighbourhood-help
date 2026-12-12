-- Migration 0025: scope a per-request quote price to the exact request it was approved for.
DO $migration$
DECLARE
  v_definition text;
  v_old text := 'WHERE id=p_service_pricing_id AND service_id=v_request.service_id AND active=true';
  v_new text := 'WHERE id=p_service_pricing_id AND service_id=v_request.service_id AND (request_id IS NULL OR request_id=p_request_id) AND active=true';
BEGIN
  SELECT pg_catalog.pg_get_functiondef('public.create_paystack_payment_intent(uuid,uuid,uuid)'::regprocedure)
    INTO v_definition;
  IF pg_catalog.strpos(v_definition, v_new) > 0 THEN
    RETURN;
  END IF;
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'PAYSTACK_PRICE_SCOPE_PATCH_NOT_APPLIED';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  EXECUTE v_definition;
END;
$migration$;
