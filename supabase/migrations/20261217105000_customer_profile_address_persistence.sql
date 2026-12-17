-- Persist customer profile details and saved service addresses.
-- All RPCs are called only by the authenticated customer workflow Edge Function.
begin;

create or replace function public.set_customer_default_area(
  p_customer_id uuid,
  p_area_id uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_display_name text;
begin
  select coalesce(
    nullif(pg_catalog.btrim(au.raw_user_meta_data ->> 'display_name'), ''),
    nullif(pg_catalog.btrim(au.raw_user_meta_data ->> 'full_name'), ''),
    nullif(pg_catalog.btrim(au.raw_user_meta_data ->> 'name'), ''),
    nullif(pg_catalog.split_part(coalesce(au.email, ''), '@', 1), ''),
    'Neighbour'
  ) into v_display_name
  from auth.users au
  where au.id = p_customer_id;

  v_display_name := coalesce(v_display_name, 'Neighbour');

  insert into public.customer_profiles
    (user_id, display_name, default_area_id, created_at, updated_at)
  values
    (p_customer_id, v_display_name, p_area_id, pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
  on conflict (user_id) do update
    set default_area_id = excluded.default_area_id,
        updated_at = excluded.updated_at;
end;
$function$;

create or replace function public.save_customer_address(
  p_customer_id uuid,
  p_address_id uuid,
  p_label text,
  p_address_line text,
  p_area_name text,
  p_instructions text,
  p_is_default boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_area_id uuid;
  v_area_name text;
  v_existing_default boolean := false;
  v_other_default boolean := false;
  v_make_default boolean := false;
  v_address public.customer_addresses%rowtype;
  v_label text;
  v_instructions text;
begin
  if p_customer_id is null
     or p_address_line is null
     or pg_catalog.char_length(pg_catalog.btrim(p_address_line)) < 6
     or pg_catalog.char_length(pg_catalog.btrim(p_address_line)) > 300
     or p_area_name is null
     or pg_catalog.char_length(pg_catalog.btrim(p_area_name)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_area_name)) > 80
     or (p_label is not null and pg_catalog.char_length(pg_catalog.btrim(p_label)) > 40)
     or (p_instructions is not null and pg_catalog.char_length(pg_catalog.btrim(p_instructions)) > 500) then
    raise exception using errcode = 'P0001', message = 'INVALID_CUSTOMER_ADDRESS_INPUT';
  end if;

  if not exists (
    select 1 from public.users u
    where u.id = p_customer_id
      and u.status::text = 'active'
      and u.email_verified_at is not null
      and u.deleted_at is null
  ) or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_customer_id and ur.role::text = 'customer'
  ) then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_ACCESS_REQUIRED';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_customer_id::text || ':customer-addresses', 0)
  );

  select a.id, a.name into v_area_id, v_area_name
  from public.areas a
  where a.active is true
    and pg_catalog.lower(pg_catalog.btrim(a.name)) = pg_catalog.lower(pg_catalog.btrim(p_area_name))
  limit 1;
  if v_area_id is null then
    raise exception using errcode = 'P0001', message = 'INVALID_CUSTOMER_ADDRESS_AREA';
  end if;

  if p_address_id is not null then
    select ca.* into v_address
    from public.customer_addresses ca
    where ca.id = p_address_id and ca.customer_id = p_customer_id
    for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'CUSTOMER_ADDRESS_NOT_FOUND';
    end if;
    v_existing_default := v_address.is_default;
  end if;

  select exists (
    select 1 from public.customer_addresses ca
    where ca.customer_id = p_customer_id
      and ca.is_default is true
      and (p_address_id is null or ca.id <> p_address_id)
  ) into v_other_default;

  v_make_default := coalesce(p_is_default, false) or v_existing_default or not v_other_default;
  if v_make_default then
    update public.customer_addresses ca
       set is_default = false, updated_at = pg_catalog.clock_timestamp()
     where ca.customer_id = p_customer_id
       and ca.is_default is true
       and (p_address_id is null or ca.id <> p_address_id);
  end if;

  v_label := nullif(pg_catalog.btrim(p_label), '');
  v_instructions := nullif(pg_catalog.btrim(p_instructions), '');

  if p_address_id is null then
    insert into public.customer_addresses
      (customer_id, label, address_line, area_id, instructions, is_default)
    values
      (p_customer_id, v_label, pg_catalog.btrim(p_address_line), v_area_id, v_instructions, v_make_default)
    returning * into v_address;
  else
    update public.customer_addresses ca
       set label = v_label,
           address_line = pg_catalog.btrim(p_address_line),
           area_id = v_area_id,
           instructions = v_instructions,
           is_default = v_make_default,
           updated_at = pg_catalog.clock_timestamp()
     where ca.id = p_address_id and ca.customer_id = p_customer_id
    returning * into v_address;
  end if;

  if v_address.is_default then
    perform public.set_customer_default_area(p_customer_id, v_area_id);
  end if;

  insert into public.audit_events (actor_id, action, resource_type, resource_id, reason_code, metadata)
  values (p_customer_id, 'customer.address_saved', 'customer_address', v_address.id,
          'customer_address_change',
          pg_catalog.jsonb_build_object('area_id', v_area_id, 'is_default', v_address.is_default));

  return pg_catalog.jsonb_build_object(
    'id', v_address.id,
    'label', v_address.label,
    'address_line', v_address.address_line,
    'area_id', v_address.area_id,
    'area', v_area_name,
    'instructions', v_address.instructions,
    'is_default', v_address.is_default,
    'created_at', v_address.created_at,
    'updated_at', v_address.updated_at
  );
end;
$function$;

create or replace function public.set_customer_address_default(
  p_customer_id uuid,
  p_address_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_address public.customer_addresses%rowtype;
  v_area_name text;
begin
  if p_customer_id is null or p_address_id is null then
    raise exception using errcode = 'P0001', message = 'INVALID_CUSTOMER_ADDRESS_INPUT';
  end if;
  if not exists (
    select 1 from public.users u
    where u.id = p_customer_id and u.status::text = 'active'
      and u.email_verified_at is not null and u.deleted_at is null
  ) or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_customer_id and ur.role::text = 'customer'
  ) then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_ACCESS_REQUIRED';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_customer_id::text || ':customer-addresses', 0)
  );

  select ca.* into v_address
  from public.customer_addresses ca
  where ca.id = p_address_id and ca.customer_id = p_customer_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_ADDRESS_NOT_FOUND';
  end if;

  update public.customer_addresses ca
     set is_default = false, updated_at = pg_catalog.clock_timestamp()
   where ca.customer_id = p_customer_id and ca.is_default is true and ca.id <> p_address_id;

  update public.customer_addresses ca
     set is_default = true, updated_at = pg_catalog.clock_timestamp()
   where ca.id = p_address_id and ca.customer_id = p_customer_id
  returning * into v_address;

  select a.name into v_area_name from public.areas a where a.id = v_address.area_id;
  perform public.set_customer_default_area(p_customer_id, v_address.area_id);

  insert into public.audit_events (actor_id, action, resource_type, resource_id, reason_code, metadata)
  values (p_customer_id, 'customer.address_default_changed', 'customer_address', v_address.id,
          'customer_address_default_change', pg_catalog.jsonb_build_object('area_id', v_address.area_id));

  return pg_catalog.jsonb_build_object(
    'id', v_address.id, 'label', v_address.label, 'address_line', v_address.address_line,
    'area_id', v_address.area_id, 'area', v_area_name, 'instructions', v_address.instructions,
    'is_default', v_address.is_default, 'created_at', v_address.created_at, 'updated_at', v_address.updated_at
  );
end;
$function$;

create or replace function public.delete_customer_address(
  p_customer_id uuid,
  p_address_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_address public.customer_addresses%rowtype;
  v_next public.customer_addresses%rowtype;
  v_area_name text;
begin
  if p_customer_id is null or p_address_id is null then
    raise exception using errcode = 'P0001', message = 'INVALID_CUSTOMER_ADDRESS_INPUT';
  end if;
  if not exists (
    select 1 from public.users u
    where u.id = p_customer_id and u.status::text = 'active'
      and u.email_verified_at is not null and u.deleted_at is null
  ) or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_customer_id and ur.role::text = 'customer'
  ) then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_ACCESS_REQUIRED';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_customer_id::text || ':customer-addresses', 0)
  );

  select ca.* into v_address
  from public.customer_addresses ca
  where ca.id = p_address_id and ca.customer_id = p_customer_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_ADDRESS_NOT_FOUND';
  end if;

  delete from public.customer_addresses ca
   where ca.id = p_address_id and ca.customer_id = p_customer_id;

  if v_address.is_default then
    select ca.* into v_next
    from public.customer_addresses ca
    where ca.customer_id = p_customer_id
    order by ca.created_at asc, ca.id asc
    limit 1
    for update;

    if found then
      update public.customer_addresses ca
         set is_default = true, updated_at = pg_catalog.clock_timestamp()
       where ca.id = v_next.id and ca.customer_id = p_customer_id
      returning * into v_next;
      perform public.set_customer_default_area(p_customer_id, v_next.area_id);
    else
      update public.customer_profiles cp
         set default_area_id = null, updated_at = pg_catalog.clock_timestamp()
       where cp.user_id = p_customer_id;
    end if;
  end if;

  insert into public.audit_events (actor_id, action, resource_type, resource_id, reason_code, metadata)
  values (p_customer_id, 'customer.address_deleted', 'customer_address', v_address.id,
          'customer_address_removal', pg_catalog.jsonb_build_object('was_default', v_address.is_default));

  return pg_catalog.jsonb_build_object('id', v_address.id, 'deleted', true);
end;
$function$;

create or replace function public.update_customer_profile(
  p_customer_id uuid,
  p_display_name text,
  p_phone_e164 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text;
begin
  v_name := pg_catalog.btrim(coalesce(p_display_name, ''));
  if p_customer_id is null
     or pg_catalog.char_length(v_name) < 2
     or pg_catalog.char_length(v_name) > 100
     or (p_phone_e164 is not null and p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$') then
    raise exception using errcode = 'P0001', message = 'INVALID_CUSTOMER_PROFILE_INPUT';
  end if;

  if not exists (
    select 1 from public.users u
    where u.id = p_customer_id and u.status::text = 'active'
      and u.email_verified_at is not null and u.deleted_at is null
  ) or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_customer_id and ur.role::text = 'customer'
  ) then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_ACCESS_REQUIRED';
  end if;

  begin
    update public.users u
       set phone_e164 = p_phone_e164,
           phone_verified_at = case
             when coalesce(u.phone_e164, '') is distinct from coalesce(p_phone_e164, '') then null
             else u.phone_verified_at
           end,
           updated_at = pg_catalog.clock_timestamp()
     where u.id = p_customer_id;

    insert into public.customer_profiles (user_id, display_name, created_at, updated_at)
    values (p_customer_id, v_name, pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    on conflict (user_id) do update
      set display_name = excluded.display_name, updated_at = excluded.updated_at;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'CUSTOMER_PHONE_ALREADY_USED';
  end;

  insert into public.audit_events (actor_id, action, resource_type, resource_id, reason_code, metadata)
  values (p_customer_id, 'customer.profile_updated', 'customer_profile', p_customer_id,
          'customer_profile_change',
          pg_catalog.jsonb_build_object('display_name_updated', true, 'phone_provided', p_phone_e164 is not null));

  return pg_catalog.jsonb_build_object('user_id', p_customer_id, 'display_name', v_name, 'phone_e164', p_phone_e164);
end;
$function$;

-- Keep the app's account identity table aligned only after Supabase confirms an email change.
create or replace function public.sync_customer_email_after_auth_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.users u
       set email = new.email,
           email_normalized = pg_catalog.lower(pg_catalog.btrim(new.email)),
           updated_at = pg_catalog.clock_timestamp()
     where u.id = new.id;

    insert into public.audit_events (actor_id, action, resource_type, resource_id, reason_code, metadata)
    values (new.id, 'customer.email_updated', 'user', new.id,
            'auth_email_confirmation', pg_catalog.jsonb_build_object('confirmed', true));
  end if;
  return new;
end;
$function$;

drop trigger if exists sync_public_user_email_after_confirmation on auth.users;
create trigger sync_public_user_email_after_confirmation
after update of email on auth.users
for each row
when (old.email is distinct from new.email)
execute function public.sync_customer_email_after_auth_confirmation();

revoke all on function public.sync_customer_email_after_auth_confirmation() from public, anon, authenticated, service_role;

revoke all on function public.set_customer_default_area(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.save_customer_address(uuid, uuid, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.set_customer_address_default(uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_customer_address(uuid, uuid) from public, anon, authenticated;
revoke all on function public.update_customer_profile(uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_customer_address(uuid, uuid, text, text, text, text, boolean) to service_role;
grant execute on function public.set_customer_address_default(uuid, uuid) to service_role;
grant execute on function public.delete_customer_address(uuid, uuid) to service_role;
grant execute on function public.update_customer_profile(uuid, text, text) to service_role;

commit;
