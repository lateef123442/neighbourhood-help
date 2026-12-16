-- Allow verified helper accounts and applicants to open their own support cases.
-- The existing support_cases.customer_id column is the account owner reference for both requester roles.
CREATE OR REPLACE FUNCTION public.create_helper_support_case(
  p_helper_id uuid,
  p_request_id uuid,
  p_category text,
  p_priority text,
  p_first_message text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_case public.support_cases%ROWTYPE;
  v_message public.support_messages%ROWTYPE;
BEGIN
  IF p_helper_id IS NULL
     OR p_category IS NULL OR pg_catalog.length(pg_catalog.btrim(p_category)) < 3 OR pg_catalog.length(p_category) > 80
     OR p_priority NOT IN ('low','normal','high','urgent')
     OR p_first_message IS NULL OR pg_catalog.length(pg_catalog.btrim(p_first_message)) < 10 OR pg_catalog.length(p_first_message) > 5000
  THEN RAISE EXCEPTION 'INVALID_SUPPORT_CASE_INPUT'; END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_helper_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT (
       EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_helper_id AND role='helper'::public.app_role)
       OR EXISTS (SELECT 1 FROM public.helper_applications WHERE user_id=p_helper_id)
       OR EXISTS (SELECT 1 FROM public.helper_profiles WHERE user_id=p_helper_id)
     )
  THEN RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED'; END IF;

  IF p_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.assignments AS a
     WHERE a.request_id=p_request_id AND a.helper_id=p_helper_id
       AND a.status::text IN ('assigned','on_the_way','in_progress','awaiting_confirmation')
  ) THEN RAISE EXCEPTION 'HELPER_REQUEST_NOT_FOUND'; END IF;

  INSERT INTO public.support_cases(customer_id,request_id,category,priority,status)
  VALUES(p_helper_id,p_request_id,pg_catalog.btrim(p_category),p_priority,'open'::public.support_case_status)
  RETURNING * INTO v_case;

  INSERT INTO public.support_messages(case_id,author_id,body)
  VALUES(v_case.id,p_helper_id,pg_catalog.btrim(p_first_message))
  RETURNING * INTO v_message;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_helper_id,'support.case_created','support_case',v_case.id,'helper_support_request');
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('support.case_created','support_case',v_case.id,
    pg_catalog.jsonb_build_object('caseId',v_case.id,'requesterId',p_helper_id,'requesterRole','helper','requestId',p_request_id));

  RETURN pg_catalog.jsonb_build_object(
    'id',v_case.id,'request_id',v_case.request_id,'category',v_case.category,
    'priority',v_case.priority,'status',v_case.status::text,'created_at',v_case.created_at,
    'first_message',pg_catalog.jsonb_build_object('id',v_message.id,'body',v_message.body,'created_at',v_message.created_at)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_helper_support_case(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_helper_support_case(uuid, uuid, text, text, text) TO service_role;
