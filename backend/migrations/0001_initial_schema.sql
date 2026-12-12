CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE account_status AS ENUM ('pending_verification', 'active', 'suspended', 'deleted');
CREATE TYPE app_role AS ENUM ('customer', 'helper', 'support_agent', 'verification_reviewer', 'operations_admin');
CREATE TYPE helper_application_status AS ENUM ('draft', 'submitted', 'under_review', 'more_information_required', 'approved', 'rejected', 'appeal_requested');
CREATE TYPE helper_approval_state AS ENUM ('pending', 'approved', 'suspended', 'rejected');
CREATE TYPE photo_check_state AS ENUM ('not_submitted', 'pending', 'verified', 'failed');
CREATE TYPE request_status AS ENUM ('matching', 'assigned', 'on_the_way', 'in_progress', 'awaiting_confirmation', 'completed', 'cancelled');
CREATE TYPE offer_status AS ENUM ('offered', 'accepted', 'declined', 'expired', 'withdrawn');
CREATE TYPE assignment_status AS ENUM ('assigned', 'on_the_way', 'in_progress', 'awaiting_confirmation', 'completed', 'cancelled');
CREATE TYPE routine_status AS ENUM ('active', 'paused', 'cancelled');
CREATE TYPE support_case_status AS ENUM ('open', 'in_progress', 'waiting_for_customer', 'resolved', 'closed');
CREATE TYPE payment_status AS ENUM ('created', 'requires_action', 'authorized', 'captured', 'failed', 'cancelled', 'partially_refunded', 'refunded', 'disputed');
CREATE TYPE payout_status AS ENUM ('pending', 'processing', 'paid', 'failed', 'reversed');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  email_normalized text NOT NULL UNIQUE,
  phone_e164 text UNIQUE,
  password_hash text NOT NULL,
  status account_status NOT NULL DEFAULT 'pending_verification',
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT users_email_normalized_lower CHECK (email_normalized = lower(email_normalized))
);

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role app_role NOT NULL,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  refresh_token_hash char(64) NOT NULL UNIQUE,
  device_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by_session_id uuid REFERENCES sessions(id) ON DELETE SET NULL
);
CREATE INDEX sessions_user_active_idx ON sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX sessions_family_idx ON sessions(family_id);

CREATE TABLE areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  parent_area_id uuid REFERENCES areas(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE services (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  icon text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE customer_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  default_area_id uuid REFERENCES areas(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE customer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text,
  address_line text NOT NULL,
  area_id uuid NOT NULL REFERENCES areas(id),
  instructions text,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_addresses_owner_idx ON customer_addresses(customer_id, created_at DESC);
CREATE UNIQUE INDEX customer_addresses_one_default_idx ON customer_addresses(customer_id) WHERE is_default;

CREATE TABLE helper_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  public_name text NOT NULL,
  specialty text NOT NULL DEFAULT 'Neighbourhood helper',
  availability_state text NOT NULL DEFAULT 'offline' CHECK (availability_state IN ('online', 'offline', 'busy')),
  capacity_limit smallint NOT NULL DEFAULT 1 CHECK (capacity_limit BETWEEN 1 AND 20),
  approval_state helper_approval_state NOT NULL DEFAULT 'pending',
  photo_check_state photo_check_state NOT NULL DEFAULT 'not_submitted',
  verified_phone boolean NOT NULL DEFAULT false,
  rating_average numeric(3,2) NOT NULL DEFAULT 0 CHECK (rating_average BETWEEN 0 AND 5),
  rating_count integer NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  completed_jobs integer NOT NULL DEFAULT 0 CHECK (completed_jobs >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE helper_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status helper_application_status NOT NULL DEFAULT 'draft',
  full_name text NOT NULL,
  phone_e164 text,
  availability_preference boolean NOT NULL DEFAULT true,
  consent_version text NOT NULL,
  verification_consent_at timestamptz NOT NULL,
  submitted_at timestamptz,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  decision_reason_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX helper_applications_review_queue_idx ON helper_applications(status, submitted_at) WHERE status IN ('submitted', 'under_review', 'more_information_required');
CREATE INDEX helper_applications_owner_idx ON helper_applications(user_id, created_at DESC);

CREATE TABLE helper_application_services (
  application_id uuid NOT NULL REFERENCES helper_applications(id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES services(id),
  PRIMARY KEY (application_id, service_id)
);
CREATE TABLE helper_application_areas (
  application_id uuid NOT NULL REFERENCES helper_applications(id) ON DELETE CASCADE,
  area_id uuid NOT NULL REFERENCES areas(id),
  PRIMARY KEY (application_id, area_id)
);
CREATE TABLE helper_services (
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES services(id),
  approval_state text NOT NULL DEFAULT 'pending' CHECK (approval_state IN ('pending', 'approved', 'rejected')),
  PRIMARY KEY (helper_id, service_id)
);
CREATE TABLE helper_areas (
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id) ON DELETE CASCADE,
  area_id uuid NOT NULL REFERENCES areas(id),
  approval_state text NOT NULL DEFAULT 'pending' CHECK (approval_state IN ('pending', 'approved', 'rejected')),
  PRIMARY KEY (helper_id, area_id)
);

CREATE TABLE verification_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES helper_applications(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('profile_photo', 'identity_front', 'identity_back', 'qualification')),
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  checksum_sha256 char(64) NOT NULL,
  scan_state text NOT NULL DEFAULT 'quarantined' CHECK (scan_state IN ('quarantined', 'clean', 'rejected')),
  review_state text NOT NULL DEFAULT 'pending' CHECK (review_state IN ('pending', 'accepted', 'rejected')),
  expires_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_evidence_application_idx ON verification_evidence(application_id, created_at);

CREATE TABLE verification_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES helper_applications(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES users(id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'more_information_required', 'suspended')),
  reason_code text NOT NULL,
  notes_reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_reviews_application_idx ON verification_reviews(application_id, created_at DESC);

CREATE TABLE service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users(id),
  service_id text NOT NULL REFERENCES services(id),
  area_id uuid NOT NULL REFERENCES areas(id),
  task_title text NOT NULL,
  description text NOT NULL,
  address_snapshot jsonb NOT NULL,
  preferred_window text NOT NULL,
  scheduled_at timestamptz,
  status request_status NOT NULL DEFAULT 'matching',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  completed_at timestamptz,
  CHECK (jsonb_typeof(address_snapshot) = 'object')
);
CREATE INDEX service_requests_customer_idx ON service_requests(customer_id, created_at DESC);
CREATE INDEX service_requests_matching_idx ON service_requests(status, area_id, service_id, created_at) WHERE status = 'matching';
CREATE INDEX service_requests_status_idx ON service_requests(status, updated_at DESC);

CREATE TABLE request_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id),
  status offer_status NOT NULL DEFAULT 'offered',
  offered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, helper_id),
  CHECK (expires_at > offered_at)
);
CREATE INDEX request_offers_helper_active_idx ON request_offers(helper_id, expires_at) WHERE status = 'offered';
CREATE INDEX request_offers_expiry_idx ON request_offers(expires_at) WHERE status = 'offered';

CREATE TABLE assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id),
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id),
  accepted_offer_id uuid UNIQUE REFERENCES request_offers(id),
  status assignment_status NOT NULL DEFAULT 'assigned',
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX assignments_one_active_per_request_idx ON assignments(request_id)
  WHERE status IN ('assigned', 'on_the_way', 'in_progress', 'awaiting_confirmation');
CREATE INDEX assignments_helper_active_idx ON assignments(helper_id, status) WHERE ended_at IS NULL;

CREATE TABLE request_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  from_status request_status,
  to_status request_status NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reason_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX request_status_events_request_idx ON request_status_events(request_id, created_at);

CREATE TABLE completion_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, token_hash)
);
CREATE INDEX completion_tokens_active_idx ON completion_tokens(request_id, expires_at) WHERE consumed_at IS NULL;

CREATE TABLE location_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id),
  consent_version text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  stopped_at timestamptz
);
CREATE UNIQUE INDEX location_sessions_one_active_idx ON location_sessions(request_id) WHERE stopped_at IS NULL;
CREATE TABLE location_updates (
  id bigserial PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES location_sessions(id) ON DELETE CASCADE,
  latitude numeric(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude numeric(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m numeric(8,2),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX location_updates_latest_idx ON location_updates(session_id, recorded_at DESC);
CREATE INDEX location_updates_expiry_idx ON location_updates(expires_at);

CREATE TABLE routine_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES services(id),
  area_id uuid NOT NULL REFERENCES areas(id),
  title text NOT NULL,
  address_snapshot jsonb NOT NULL,
  frequency_rule jsonb NOT NULL,
  timezone text NOT NULL,
  next_run_at timestamptz NOT NULL,
  status routine_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX routine_schedules_due_idx ON routine_schedules(next_run_at) WHERE status = 'active';
CREATE TABLE routine_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id uuid NOT NULL REFERENCES routine_schedules(id) ON DELETE CASCADE,
  scheduled_for timestamptz NOT NULL,
  request_id uuid REFERENCES service_requests(id) ON DELETE SET NULL,
  generation_status text NOT NULL DEFAULT 'pending' CHECK (generation_status IN ('pending', 'created', 'failed', 'skipped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (routine_id, scheduled_for)
);

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES service_requests(id),
  customer_id uuid NOT NULL REFERENCES users(id),
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  moderation_state text NOT NULL DEFAULT 'pending' CHECK (moderation_state IN ('pending', 'published', 'hidden', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_helper_public_idx ON reviews(helper_id, created_at DESC) WHERE moderation_state = 'published';

CREATE TABLE support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users(id),
  request_id uuid REFERENCES service_requests(id) ON DELETE SET NULL,
  category text NOT NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status support_case_status NOT NULL DEFAULT 'open',
  assigned_agent_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_cases_queue_idx ON support_cases(status, priority, created_at);
CREATE INDEX support_cases_customer_idx ON support_cases(customer_id, created_at DESC);
CREATE TABLE support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES support_cases(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  attachment_reference uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_messages_case_idx ON support_messages(case_id, created_at);

CREATE TABLE notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  request_updates boolean NOT NULL DEFAULT true,
  routine_reminders boolean NOT NULL DEFAULT true,
  community_news boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  payload_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_unread_idx ON notifications(user_id, created_at DESC) WHERE read_at IS NULL;

CREATE TABLE payment_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id),
  customer_id uuid NOT NULL REFERENCES users(id),
  provider text NOT NULL,
  provider_reference text,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL,
  status payment_status NOT NULL DEFAULT 'created',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_reference)
);
CREATE INDEX payment_intents_request_idx ON payment_intents(request_id, created_at DESC);
CREATE TABLE payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL REFERENCES payment_intents(id) ON DELETE CASCADE,
  provider_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  payload_digest char(64) NOT NULL,
  verified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL REFERENCES payment_intents(id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  reason_code text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE helper_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  helper_id uuid NOT NULL REFERENCES helper_profiles(user_id),
  request_id uuid NOT NULL UNIQUE REFERENCES service_requests(id),
  gross_minor bigint NOT NULL CHECK (gross_minor >= 0),
  fee_minor bigint NOT NULL CHECK (fee_minor >= 0),
  net_minor bigint NOT NULL CHECK (net_minor >= 0),
  currency char(3) NOT NULL,
  status payout_status NOT NULL DEFAULT 'pending',
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (gross_minor = fee_minor + net_minor)
);

CREATE TABLE email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_verification_user_idx ON email_verification_tokens(user_id, expires_at DESC);
CREATE TABLE password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid,
  reason_code text,
  correlation_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_resource_idx ON audit_events(resource_type, resource_id, created_at DESC);
CREATE INDEX audit_events_actor_idx ON audit_events(actor_id, created_at DESC);
CREATE TABLE outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL,
  available_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts smallint NOT NULL DEFAULT 0,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_events_pending_idx ON outbox_events(available_at, created_at) WHERE published_at IS NULL;
CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  route_key text NOT NULL,
  idempotency_key text NOT NULL,
  request_digest char(64) NOT NULL,
  response_body jsonb,
  response_status smallint,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_id, route_key, idempotency_key)
);
CREATE INDEX idempotency_expiry_idx ON idempotency_keys(expires_at);

