import { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/authenticate.js";
import { HttpError } from "../lib/http-error.js";
import { withTransaction } from "../db/transaction.js";

const submitSchema = z.strictObject({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, "Use an international phone number, for example +2348012345678."),
  services: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
  areas: z.array(z.string().trim().min(1).max(80)).min(1).max(30),
  available: z.boolean().default(true),
  verificationConsent: z.literal(true),
  consentVersion: z.string().trim().min(1).max(40),
}).strict();

const decisionSchema = z.strictObject({
  decision: z.enum(["approved", "rejected", "more_information_required"]),
  reasonCode: z.string().trim().min(2).max(80),
  notesReference: z.string().trim().max(200).optional(),
}).strict();

export function createHelperApplicationsRouter(pool: Pool): Router {
  const router = Router();
  router.use(authenticate(pool));

  router.post("/", requireRole("customer"), async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const input = submitSchema.parse(req.body);

    const submitted = await withTransaction(pool, async (client) => {
      const knownServices = await client.query(
        "SELECT id FROM services WHERE active = true AND id = ANY($1::text[])", [input.services],
      );
      if (knownServices.rowCount !== new Set(input.services).size) {
        throw new HttpError(400, "INVALID_SERVICES", "One or more selected services are unavailable.");
      }
      const knownAreas = await client.query(
        "SELECT id, name FROM areas WHERE active = true AND lower(name) = ANY($1::text[])",
        [input.areas.map((area) => area.toLowerCase())],
      );
      if (knownAreas.rowCount !== new Set(input.areas.map((area) => area.toLowerCase())).size) {
        throw new HttpError(400, "INVALID_AREAS", "One or more selected neighbourhoods are unavailable.");
      }

      const activeApplication = await client.query(
        `SELECT id, status FROM helper_applications
          WHERE user_id = $1 AND status IN ('submitted', 'under_review')
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [actor.id],
      );
      if (activeApplication.rowCount) {
        throw new HttpError(409, "APPLICATION_ALREADY_UNDER_REVIEW", "Your helper application is already being reviewed.");
      }

      const needsResubmission = await client.query(
        `SELECT id FROM helper_applications
          WHERE user_id = $1 AND status = 'more_information_required'
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [actor.id],
      );
      let application: { id: string; status: string };
      if (needsResubmission.rowCount) {
        const previousId = (needsResubmission.rows[0] as { id: string }).id;
        const updated = await client.query(
          `UPDATE helper_applications SET status = 'submitted', full_name = $2, phone_e164 = $3,
             availability_preference = $4, consent_version = $5, verification_consent_at = now(),
             submitted_at = now(), reviewed_by = NULL, reviewed_at = NULL, decision_reason_code = NULL,
             updated_at = now()
           WHERE id = $1 RETURNING id, status`,
          [previousId, input.fullName, input.phone, input.available, input.consentVersion],
        );
        application = updated.rows[0] as { id: string; status: string };
        await client.query("DELETE FROM helper_application_services WHERE application_id = $1", [application.id]);
        await client.query("DELETE FROM helper_application_areas WHERE application_id = $1", [application.id]);
      } else {
        const applicationResult = await client.query(
          `INSERT INTO helper_applications
             (user_id, status, full_name, phone_e164, availability_preference, consent_version, verification_consent_at, submitted_at)
           VALUES ($1, 'submitted', $2, $3, $4, $5, now(), now())
           RETURNING id, status`,
          [actor.id, input.fullName, input.phone, input.available, input.consentVersion],
        );
        application = applicationResult.rows[0] as { id: string; status: string };
      }
      await client.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'helper') ON CONFLICT DO NOTHING", [actor.id]);
      await client.query(
        `INSERT INTO helper_profiles (user_id, public_name, availability_state, approval_state)
         VALUES ($1, $2, $3, 'pending')
         ON CONFLICT (user_id) DO UPDATE SET public_name = EXCLUDED.public_name,
           availability_state = EXCLUDED.availability_state, updated_at = now()`,
        [actor.id, input.fullName, input.available ? "online" : "offline"],
      );
      for (const serviceId of [...new Set(input.services)]) {
        await client.query("INSERT INTO helper_application_services (application_id, service_id) VALUES ($1, $2)", [application.id, serviceId]);
      }
      for (const area of knownAreas.rows as Array<{ id: string; name: string }>) {
        await client.query("INSERT INTO helper_application_areas (application_id, area_id) VALUES ($1, $2)", [application.id, area.id]);
      }
      await client.query(
        `INSERT INTO audit_events (actor_id, action, resource_type, resource_id, reason_code)
         VALUES ($1, 'helper_application.submitted', 'helper_application', $2, 'applicant_submission')`,
        [actor.id, application.id],
      );
      await client.query(
        `INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
         VALUES ('helper_application.submitted', 'helper_application', $1, $2::jsonb)`,
        [application.id, JSON.stringify({ applicationId: application.id, applicantId: actor.id })],
      );
      return { ...application, services: input.services, areas: input.areas, evidenceUploadEnabled: false };
    });
    res.status(201).json({ data: submitted });
  });

  router.get("/me", requireRole("helper"), async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const result = await pool.query(
      `SELECT ha.id, ha.status, ha.full_name, ha.phone_e164, ha.availability_preference,
              ha.consent_version, ha.submitted_at, ha.reviewed_at, ha.decision_reason_code,
              COALESCE((SELECT jsonb_agg(s.id ORDER BY s.name)
                          FROM helper_application_services hasv JOIN services s ON s.id = hasv.service_id
                         WHERE hasv.application_id = ha.id), '[]'::jsonb) AS services,
              COALESCE((SELECT jsonb_agg(a.name ORDER BY a.name)
                          FROM helper_application_areas haav JOIN areas a ON a.id = haav.area_id
                         WHERE haav.application_id = ha.id), '[]'::jsonb) AS areas,
              (SELECT count(*)::int FROM verification_evidence ve WHERE ve.application_id = ha.id AND ve.deleted_at IS NULL) AS evidence_count
         FROM helper_applications ha
        WHERE ha.user_id = $1 ORDER BY ha.created_at DESC LIMIT 1`,
      [actor.id],
    );
    res.json({ data: result.rows[0] ?? null });
  });

  router.post("/:applicationId/decision", requireRole("verification_reviewer", "operations_admin"), async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const input = decisionSchema.parse(req.body);
    const decided = await withTransaction(pool, async (client) => {
      const found = await client.query(
        `SELECT id, user_id, status FROM helper_applications WHERE id = $1 FOR UPDATE`,
        [req.params.applicationId],
      );
      const application = found.rows[0] as { id: string; user_id: string; status: string } | undefined;
      if (!application) throw new HttpError(404, "APPLICATION_NOT_FOUND", "This helper application could not be found.");
      if (!["submitted", "under_review", "more_information_required", "appeal_requested"].includes(application.status)) {
        throw new HttpError(409, "APPLICATION_NOT_REVIEWABLE", "This application is not awaiting a review decision.");
      }

      if (input.decision === "approved") {
        const evidence = await client.query(
          `SELECT kind FROM verification_evidence
            WHERE application_id = $1 AND deleted_at IS NULL AND scan_state = 'clean' AND review_state = 'accepted'`,
          [application.id],
        );
        const kinds = new Set((evidence.rows as Array<{ kind: string }>).map((row) => row.kind));
        if (!["profile_photo", "identity_front", "identity_back"].every((kind) => kinds.has(kind))) {
          throw new HttpError(409, "VERIFIED_EVIDENCE_REQUIRED", "Approval requires clean, privately stored and reviewed profile and identity evidence.");
        }
      }

      const status = input.decision;
      await client.query(
        `UPDATE helper_applications SET status = $2, reviewed_by = $3, reviewed_at = now(),
           decision_reason_code = $4, updated_at = now() WHERE id = $1`,
        [application.id, status, actor.id, input.reasonCode],
      );
      await client.query(
        `INSERT INTO verification_reviews (application_id, reviewer_id, decision, reason_code, notes_reference)
         VALUES ($1, $2, $3, $4, $5)`,
        [application.id, actor.id, status, input.reasonCode, input.notesReference ?? null],
      );

      if (status === "approved") {
        await client.query(
          `UPDATE helper_profiles SET approval_state = 'approved', photo_check_state = 'verified', updated_at = now() WHERE user_id = $1`,
          [application.user_id],
        );
        await client.query(
          `INSERT INTO helper_services (helper_id, service_id, approval_state)
           SELECT $1, service_id, 'approved' FROM helper_application_services WHERE application_id = $2
           ON CONFLICT (helper_id, service_id) DO UPDATE SET approval_state = 'approved'`,
          [application.user_id, application.id],
        );
        await client.query(
          `INSERT INTO helper_areas (helper_id, area_id, approval_state)
           SELECT $1, area_id, 'approved' FROM helper_application_areas WHERE application_id = $2
           ON CONFLICT (helper_id, area_id) DO UPDATE SET approval_state = 'approved'`,
          [application.user_id, application.id],
        );
      } else if (status === "rejected") {
        await client.query(
          `UPDATE helper_profiles SET approval_state = 'rejected', availability_state = 'offline', updated_at = now() WHERE user_id = $1`,
          [application.user_id],
        );
      } else if (status === "more_information_required") {
        await client.query("UPDATE helper_profiles SET availability_state = 'offline', updated_at = now() WHERE user_id = $1", [application.user_id]);
      }

      await client.query(
        `INSERT INTO audit_events (actor_id, action, resource_type, resource_id, reason_code)
         VALUES ($1, 'helper_application.decision_recorded', 'helper_application', $2, $3)`,
        [actor.id, application.id, input.reasonCode],
      );
      await client.query(
        `INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
         VALUES ('helper_application.decision_recorded', 'helper_application', $1, $2::jsonb)`,
        [application.id, JSON.stringify({ applicationId: application.id, applicantId: application.user_id, decision: status })],
      );
      return { id: application.id, status, reviewedAt: new Date().toISOString() };
    });
    res.json({ data: decided });
  });

  return router;
}

