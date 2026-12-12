ALTER TABLE public.users
  ALTER COLUMN password_hash DROP NOT NULL;

COMMENT ON COLUMN public.users.password_hash IS
  'Legacy Express-auth hash. Supabase Auth owns credentials for new mobile accounts; this field is NULL for Supabase-managed users.';

CREATE OR REPLACE FUNCTION public.sync_supabase_auth_user_to_public()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text;
  v_name text;
  v_phone text;
  v_area_id uuid;
  v_address text;
BEGIN
  v_email := lower(trim(coalesce(NEW.email, '')));
  IF v_email = '' THEN
    RAISE EXCEPTION 'A verified email address is required for a customer account';
  END IF;

  v_name := left(
    coalesce(
      nullif(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(v_email, '@', 1), ''),
      'Neighbour'
    ),
    100
  );

  v_phone := nullif(
    regexp_replace(
      coalesce(NEW.raw_user_meta_data ->> 'phone_e164', NEW.phone, ''),
      '[^0-9+]',
      '',
      'g'
    ),
    ''
  );
  IF v_phone IS NOT NULL AND v_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    v_phone := NULL;
  END IF;

  SELECT a.id
    INTO v_area_id
    FROM public.areas AS a
   WHERE a.active = true
     AND lower(a.name) = lower(coalesce(NEW.raw_user_meta_data ->> 'default_area', ''))
   LIMIT 1;

  v_address := nullif(left(trim(coalesce(NEW.raw_user_meta_data ->> 'address_line', '')), 300), '');

  INSERT INTO public.users (
    id, email, email_normalized, phone_e164, password_hash, status, email_verified_at
  )
  VALUES (
    NEW.id,
    NEW.email,
    v_email,
    v_phone,
    NULL,
    CASE
      WHEN NEW.email_confirmed_at IS NULL THEN 'pending_verification'::public.account_status
      ELSE 'active'::public.account_status
    END,
    NEW.email_confirmed_at
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        email_normalized = EXCLUDED.email_normalized,
        phone_e164 = coalesce(EXCLUDED.phone_e164, public.users.phone_e164),
        email_verified_at = coalesce(EXCLUDED.email_verified_at, public.users.email_verified_at),
        status = CASE
          WHEN public.users.status = 'pending_verification'::public.account_status
           AND EXCLUDED.email_verified_at IS NOT NULL
            THEN 'active'::public.account_status
          ELSE public.users.status
        END,
        updated_at = now();

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'customer'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;

    INSERT INTO public.customer_profiles (user_id, display_name, default_area_id)
    VALUES (NEW.id, v_name, v_area_id)
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO public.notification_preferences (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;

    IF v_address IS NOT NULL AND v_area_id IS NOT NULL THEN
      INSERT INTO public.customer_addresses (
        customer_id, address_line, area_id, is_default
      )
      SELECT NEW.id, v_address, v_area_id, true
      WHERE NOT EXISTS (
        SELECT 1
          FROM public.customer_addresses AS existing
         WHERE existing.customer_id = NEW.id
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_supabase_auth_user_to_public() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_supabase_auth_user_sync ON auth.users;

CREATE TRIGGER on_supabase_auth_user_sync
AFTER INSERT OR UPDATE OF email, email_confirmed_at, phone, raw_user_meta_data
ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.sync_supabase_auth_user_to_public();
