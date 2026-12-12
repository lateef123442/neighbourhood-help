CREATE OR REPLACE FUNCTION public.create_customer_review(p_customer_id uuid, p_request_id uuid, p_rating smallint, p_comment text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_helper_id uuid;
  v_review public.reviews%ROWTYPE;
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL
     OR p_rating < 1 OR p_rating > 5
     OR (p_comment IS NOT NULL AND pg_catalog.length(p_comment) > 500)
  THEN RAISE EXCEPTION 'INVALID_REVIEW_INPUT'; END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_customer_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_customer_id AND role='customer'::public.app_role)
  THEN RAISE EXCEPTION 'CUSTOMER_ACCESS_REQUIRED'; END IF;

  SELECT * INTO v_request FROM public.service_requests
   WHERE id=p_request_id AND customer_id=p_customer_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;
  IF v_request.status <> 'completed'::public.request_status THEN RAISE EXCEPTION 'REQUEST_NOT_COMPLETED'; END IF;

  SELECT helper_id INTO v_helper_id FROM public.assignments
   WHERE request_id=p_request_id AND status='completed'::public.assignment_status
   ORDER BY ended_at DESC NULLS LAST LIMIT 1;
  IF v_helper_id IS NULL THEN RAISE EXCEPTION 'COMPLETED_HELPER_NOT_FOUND'; END IF;

  INSERT INTO public.reviews(request_id,customer_id,helper_id,rating,comment,moderation_state)
  VALUES(p_request_id,p_customer_id,v_helper_id,p_rating,NULLIF(pg_catalog.btrim(COALESCE(p_comment,'')),''),'pending')
  ON CONFLICT (request_id) DO NOTHING
  RETURNING * INTO v_review;
  IF NOT FOUND THEN RAISE EXCEPTION 'REVIEW_ALREADY_EXISTS'; END IF;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_customer_id,'customer.review_submitted','service_request',p_request_id,'post_completion_review');
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('customer.review_submitted','service_request',p_request_id,
    pg_catalog.jsonb_build_object('requestId',p_request_id,'customerId',p_customer_id,'helperId',v_helper_id,'reviewId',v_review.id));

  RETURN pg_catalog.jsonb_build_object('id',v_review.id,'request_id',v_review.request_id,'helper_id',v_review.helper_id,
    'rating',v_review.rating,'comment',v_review.comment,'moderation_state',v_review.moderation_state,'created_at',v_review.created_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_customer_support_case(p_customer_id uuid, p_request_id uuid, p_category text, p_priority text, p_first_message text)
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
  IF p_customer_id IS NULL
     OR p_category IS NULL OR pg_catalog.length(pg_catalog.btrim(p_category)) < 3 OR pg_catalog.length(p_category) > 80
     OR p_priority NOT IN ('low','normal','high','urgent')
     OR p_first_message IS NULL OR pg_catalog.length(pg_catalog.btrim(p_first_message)) < 10 OR pg_catalog.length(p_first_message) > 5000
  THEN RAISE EXCEPTION 'INVALID_SUPPORT_CASE_INPUT'; END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_customer_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_customer_id AND role='customer'::public.app_role)
  THEN RAISE EXCEPTION 'CUSTOMER_ACCESS_REQUIRED'; END IF;

  IF p_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.service_requests WHERE id=p_request_id AND customer_id=p_customer_id
  ) THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;

  INSERT INTO public.support_cases(customer_id,request_id,category,priority,status)
  VALUES(p_customer_id,p_request_id,pg_catalog.btrim(p_category),p_priority,'open'::public.support_case_status)
  RETURNING * INTO v_case;

  INSERT INTO public.support_messages(case_id,author_id,body)
  VALUES(v_case.id,p_customer_id,pg_catalog.btrim(p_first_message))
  RETURNING * INTO v_message;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_customer_id,'support.case_created','support_case',v_case.id,'customer_support_request');
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('support.case_created','support_case',v_case.id,
    pg_catalog.jsonb_build_object('caseId',v_case.id,'customerId',p_customer_id,'requestId',p_request_id));

  RETURN pg_catalog.jsonb_build_object('id',v_case.id,'request_id',v_case.request_id,'category',v_case.category,
    'priority',v_case.priority,'status',v_case.status::text,'created_at',v_case.created_at,
    'first_message',pg_catalog.jsonb_build_object('id',v_message.id,'body',v_message.body,'created_at',v_message.created_at));
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_due_customer_routine_requests(p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_routine public.routine_schedules%ROWTYPE;
  v_occurrence_id uuid;
  v_request public.service_requests%ROWTYPE;
  v_frequency text;
  v_next timestamptz;
  v_processed integer := 0;
BEGIN
  FOR v_routine IN
    SELECT * FROM public.routine_schedules
     WHERE status='active'::public.routine_status AND next_run_at <= pg_catalog.now()
     ORDER BY next_run_at
     LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
     FOR UPDATE SKIP LOCKED
  LOOP
    INSERT INTO public.routine_occurrences(routine_id,scheduled_for,generation_status)
    VALUES(v_routine.id,v_routine.next_run_at,'pending')
    ON CONFLICT (routine_id,scheduled_for) DO NOTHING
    RETURNING id INTO v_occurrence_id;

    IF v_occurrence_id IS NOT NULL THEN
      INSERT INTO public.service_requests(customer_id,service_id,area_id,task_title,description,address_snapshot,preferred_window,scheduled_at,status)
      VALUES(
        v_routine.customer_id,
        v_routine.service_id,
        v_routine.area_id,
        pg_catalog.left(v_routine.title,54),
        v_routine.title,
        v_routine.address_snapshot,
        'Scheduled recurring service',
        pg_catalog.greatest(v_routine.next_run_at,pg_catalog.now()+interval '5 minutes'),
        'matching'::public.request_status
      ) RETURNING * INTO v_request;

      UPDATE public.routine_occurrences SET request_id=v_request.id,generation_status='created'
       WHERE id=v_occurrence_id;

      INSERT INTO public.request_status_events(request_id,from_status,to_status,actor_id,reason_code)
      VALUES(v_request.id,NULL,'matching'::public.request_status,v_routine.customer_id,'recurring_routine_generated');
      INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
      VALUES(v_routine.customer_id,'routine.request_generated','service_request',v_request.id,'scheduled_routine');
      INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
      VALUES('request.created','service_request',v_request.id,
        pg_catalog.jsonb_build_object('requestId',v_request.id,'customerId',v_routine.customer_id,'routineId',v_routine.id));
      v_processed := v_processed + 1;
    END IF;

    v_frequency := v_routine.frequency_rule->>'frequency';
    v_next := CASE
      WHEN v_frequency='Weekly' THEN v_routine.next_run_at + interval '7 days'
      WHEN v_frequency='Every 2 weeks' THEN v_routine.next_run_at + interval '14 days'
      WHEN v_frequency='Monthly' THEN v_routine.next_run_at + interval '1 month'
      ELSE NULL
    END;
    IF v_next IS NULL THEN
      UPDATE public.routine_schedules SET status='paused'::public.routine_status,updated_at=pg_catalog.now() WHERE id=v_routine.id;
    ELSE
      WHILE v_next <= pg_catalog.now() LOOP
        v_next := CASE
          WHEN v_frequency='Weekly' THEN v_next + interval '7 days'
          WHEN v_frequency='Every 2 weeks' THEN v_next + interval '14 days'
          ELSE v_next + interval '1 month'
        END;
      END LOOP;
      UPDATE public.routine_schedules SET next_run_at=v_next,updated_at=pg_catalog.now() WHERE id=v_routine.id;
    END IF;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object('requests_created',v_processed,'processed_at',pg_catalog.now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_customer_routine(p_customer_id uuid, p_routine_id uuid, p_service_id text, p_area_name text, p_title text, p_address text, p_frequency text, p_next_run_at timestamp with time zone, p_timezone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_routine public.routine_schedules%ROWTYPE;
  v_area_id uuid;
  v_area_name text;
  v_service_id text;
  v_count integer;
  v_unit text;
BEGIN
  IF p_customer_id IS NULL
     OR p_service_id IS NULL OR pg_catalog.length(pg_catalog.btrim(p_service_id)) > 64
     OR p_title IS NULL OR pg_catalog.length(pg_catalog.btrim(p_title)) < 2 OR pg_catalog.length(p_title) > 120
     OR p_address IS NULL OR pg_catalog.length(pg_catalog.btrim(p_address)) < 5 OR pg_catalog.length(p_address) > 300
     OR p_frequency NOT IN ('Weekly','Every 2 weeks','Monthly')
     OR p_next_run_at IS NULL OR p_next_run_at <= pg_catalog.now() + interval '2 minutes'
     OR p_next_run_at > pg_catalog.now() + interval '180 days'
     OR p_timezone IS NULL OR pg_catalog.length(p_timezone) < 3 OR pg_catalog.length(p_timezone) > 64
  THEN RAISE EXCEPTION 'INVALID_ROUTINE_INPUT'; END IF;

  SELECT * INTO v_user FROM public.users WHERE id=p_customer_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_customer_id AND role='customer'::public.app_role)
  THEN RAISE EXCEPTION 'CUSTOMER_ACCESS_REQUIRED'; END IF;

  SELECT s.id,a.id,a.name INTO v_service_id,v_area_id,v_area_name
    FROM public.services s CROSS JOIN public.areas a
   WHERE s.id=pg_catalog.btrim(p_service_id) AND s.active=true
     AND pg_catalog.lower(a.name)=pg_catalog.lower(pg_catalog.btrim(p_area_name)) AND a.active=true
   LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SERVICE_OR_AREA'; END IF;

  v_count := CASE WHEN p_frequency='Weekly' THEN 1 WHEN p_frequency='Every 2 weeks' THEN 2 ELSE 1 END;
  v_unit := CASE WHEN p_frequency='Monthly' THEN 'month' ELSE 'week' END;

  IF p_routine_id IS NULL THEN
    INSERT INTO public.routine_schedules(customer_id,service_id,area_id,title,address_snapshot,frequency_rule,timezone,next_run_at,status)
    VALUES(p_customer_id,v_service_id,v_area_id,pg_catalog.btrim(p_title),
      pg_catalog.jsonb_build_object('address',pg_catalog.btrim(p_address),'area',v_area_name),
      pg_catalog.jsonb_build_object('frequency',p_frequency,'interval_count',v_count,'unit',v_unit),
      p_timezone,p_next_run_at,'active'::public.routine_status)
    RETURNING * INTO v_routine;
  ELSE
    SELECT * INTO v_routine FROM public.routine_schedules
     WHERE id=p_routine_id AND customer_id=p_customer_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ROUTINE_NOT_FOUND'; END IF;
    IF v_routine.status='cancelled'::public.routine_status THEN RAISE EXCEPTION 'ROUTINE_CANCELLED'; END IF;
    UPDATE public.routine_schedules
       SET service_id=v_service_id,area_id=v_area_id,title=pg_catalog.btrim(p_title),
           address_snapshot=pg_catalog.jsonb_build_object('address',pg_catalog.btrim(p_address),'area',v_area_name),
           frequency_rule=pg_catalog.jsonb_build_object('frequency',p_frequency,'interval_count',v_count,'unit',v_unit),
           timezone=p_timezone,next_run_at=p_next_run_at,status='active'::public.routine_status,updated_at=pg_catalog.now()
     WHERE id=p_routine_id RETURNING * INTO v_routine;
  END IF;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_customer_id,CASE WHEN p_routine_id IS NULL THEN 'routine.created' ELSE 'routine.updated' END,
    'routine_schedule',v_routine.id,'customer_routine_saved');
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('routine.saved','routine_schedule',v_routine.id,
    pg_catalog.jsonb_build_object('routineId',v_routine.id,'customerId',p_customer_id,'status',v_routine.status::text));

  RETURN pg_catalog.jsonb_build_object(
    'id',v_routine.id,'service_id',v_routine.service_id,'area',v_area_name,'title',v_routine.title,
    'address',v_routine.address_snapshot->>'address','frequency',p_frequency,'next_run_at',v_routine.next_run_at,
    'timezone',v_routine.timezone,'status',v_routine.status::text
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_support_case_message(p_actor_id uuid, p_case_id uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_case public.support_cases%ROWTYPE;
  v_message public.support_messages%ROWTYPE;
  v_is_support boolean;
BEGIN
  IF p_actor_id IS NULL OR p_case_id IS NULL OR p_body IS NULL
     OR pg_catalog.length(pg_catalog.btrim(p_body)) < 1 OR pg_catalog.length(p_body) > 5000
  THEN RAISE EXCEPTION 'INVALID_SUPPORT_MESSAGE_INPUT'; END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_actor_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
  THEN RAISE EXCEPTION 'ACTIVE_VERIFIED_ACCOUNT_REQUIRED'; END IF;

  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_actor_id
    AND role IN ('support_agent'::public.app_role,'operations_admin'::public.app_role))
    INTO v_is_support;

  SELECT * INTO v_case FROM public.support_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPORT_CASE_NOT_FOUND'; END IF;
  IF v_case.status IN ('resolved'::public.support_case_status,'closed'::public.support_case_status)
  THEN RAISE EXCEPTION 'SUPPORT_CASE_CLOSED'; END IF;

  IF NOT v_is_support AND v_case.customer_id <> p_actor_id THEN
    RAISE EXCEPTION 'SUPPORT_CASE_ACCESS_REQUIRED';
  END IF;
  IF v_is_support AND v_case.assigned_agent_id IS NOT NULL AND v_case.assigned_agent_id <> p_actor_id THEN
    RAISE EXCEPTION 'SUPPORT_CASE_ASSIGNED_TO_OTHER_AGENT';
  END IF;

  INSERT INTO public.support_messages(case_id,author_id,body)
  VALUES(p_case_id,p_actor_id,pg_catalog.btrim(p_body))
  RETURNING * INTO v_message;

  IF v_is_support THEN
    UPDATE public.support_cases
       SET assigned_agent_id=COALESCE(assigned_agent_id,p_actor_id),
           status='waiting_for_customer'::public.support_case_status,
           updated_at=pg_catalog.now()
     WHERE id=p_case_id;
  ELSE
    UPDATE public.support_cases
       SET status='open'::public.support_case_status,updated_at=pg_catalog.now()
     WHERE id=p_case_id;
  END IF;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_actor_id,'support.message_sent','support_case',p_case_id,CASE WHEN v_is_support THEN 'agent_reply' ELSE 'customer_reply' END);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('support.message_sent','support_case',p_case_id,
    pg_catalog.jsonb_build_object('caseId',p_case_id,'authorId',p_actor_id,'customerId',v_case.customer_id,
      'assignedAgentId',COALESCE(v_case.assigned_agent_id,CASE WHEN v_is_support THEN p_actor_id ELSE NULL END)));

  RETURN pg_catalog.jsonb_build_object('id',v_message.id,'case_id',v_message.case_id,'author_id',v_message.author_id,
    'body',v_message.body,'created_at',v_message.created_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_customer_routine_status(p_customer_id uuid, p_routine_id uuid, p_status routine_status)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_routine public.routine_schedules%ROWTYPE;
BEGIN
  IF p_customer_id IS NULL OR p_routine_id IS NULL OR p_status NOT IN ('active'::public.routine_status,'paused'::public.routine_status,'cancelled'::public.routine_status)
  THEN RAISE EXCEPTION 'INVALID_ROUTINE_STATUS'; END IF;

  SELECT * INTO v_routine FROM public.routine_schedules
   WHERE id=p_routine_id AND customer_id=p_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROUTINE_NOT_FOUND'; END IF;
  IF v_routine.status='cancelled'::public.routine_status THEN RAISE EXCEPTION 'ROUTINE_CANCELLED'; END IF;

  UPDATE public.routine_schedules SET status=p_status,updated_at=pg_catalog.now()
   WHERE id=p_routine_id RETURNING * INTO v_routine;

  IF p_status='cancelled'::public.routine_status THEN
    UPDATE public.routine_occurrences SET generation_status='skipped'
     WHERE routine_id=p_routine_id AND generation_status='pending' AND request_id IS NULL;
  END IF;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_customer_id,'routine.status_changed','routine_schedule',p_routine_id,p_status::text);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('routine.status_changed','routine_schedule',p_routine_id,
    pg_catalog.jsonb_build_object('routineId',p_routine_id,'customerId',p_customer_id,'status',p_status::text));

  RETURN pg_catalog.jsonb_build_object('id',v_routine.id,'status',v_routine.status::text,'next_run_at',v_routine.next_run_at);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_customer_review(uuid, uuid, smallint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_review(uuid, uuid, smallint, text) TO service_role;

REVOKE ALL ON FUNCTION public.create_customer_support_case(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_support_case(uuid, uuid, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.send_support_case_message(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_support_case_message(uuid, uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.save_customer_routine(uuid, uuid, text, text, text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_customer_routine(uuid, uuid, text, text, text, text, text, timestamptz, text) TO service_role;

REVOKE ALL ON FUNCTION public.set_customer_routine_status(uuid, uuid, public.routine_status) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_customer_routine_status(uuid, uuid, public.routine_status) TO service_role;

REVOKE ALL ON FUNCTION public.create_due_customer_routine_requests(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_due_customer_routine_requests(integer) TO service_role;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='neighbourhood-help-routines-every-minute';
SELECT cron.schedule('neighbourhood-help-routines-every-minute','* * * * *','SELECT public.create_due_customer_routine_requests(50);');
