import { Router } from "express";
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/authenticate.js";
import { HttpError } from "../lib/http-error.js";
import { withTransaction } from "../db/transaction.js";
import { customerCanCancel, isFutureDate } from "../domain/request-state.js";

const createSchema = z.object({
  serviceId: z.string().trim().min(1).max(64),
  description: z.string().trim().max(2000).default(""),
  area: z.string().trim().min(1).max(80),
  address: z.string().trim().min(5).max(300),
  preferredWindow: z.string().trim().min(1).max(120),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
});

export function createRequestsRouter(pool: Pool): Router {
  const router = Router();
  router.use(authenticate(pool), requireRole("customer"));

  router.post("/", async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const input = createSchema.parse(req.body);
    if (input.scheduledAt && !isFutureDate(input.scheduledAt)) {
      throw new HttpError(400, "INVALID_SCHEDULED_TIME", "Choose a service time in the future.");
    }
    const key = req.header("Idempotency-Key")?.trim();
    if (!key || key.length < 12 || key.length > 128) {
      throw new HttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "A unique Idempotency-Key header is required for each new request.");
    }
    const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const result = await withTransaction(pool, async (client) => {
      await client.query(
        `DELETE FROM idempotency_keys
          WHERE actor_id = $1 AND route_key = 'POST:/v1/requests'
            AND idempotency_key = $2 AND expires_at <= now()`,
        [actor.id, key],
      );
      const insertedKey = await client.query(
        `INSERT INTO idempotency_keys (actor_id, route_key, idempotency_key, request_digest, expires_at)
         VALUES ($1, 'POST:/v1/requests', $2, $3, now() + interval '24 hours')
         ON CONFLICT (actor_id, route_key, idempotency_key) DO NOTHING RETURNING id`,
        [actor.id, key, digest],
      );
      if (!insertedKey.rowCount) {
        const existing = await client.query(
          `SELECT request_digest, response_body, response_status FROM idempotency_keys
            WHERE actor_id = $1 AND route_key = 'POST:/v1/requests' AND idempotency_key = $2
            FOR UPDATE`,
          [actor.id, key],
        );
        const previous = existing.rows[0] as { request_digest: string; response_body: unknown; response_status: number | null } | undefined;
        if (!previous || previous.request_digest !== digest) throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "This request key was already used with different details.");
        if (!previous.response_body) throw new HttpError(409, "REQUEST_IN_PROGRESS", "This request is already being processed. Please retry shortly.");
        return { body: previous.response_body, status: previous.response_status ?? 201, replay: true };
      }

      const catalogue = await client.query(
        `SELECT s.id AS service_id, s.name AS service_name, a.id AS area_id, a.name AS area_name
           FROM services s CROSS JOIN areas a
          WHERE s.id = $1 AND s.active = true AND lower(a.name) = lower($2) AND a.active = true`,
        [input.serviceId, input.area],
      );
      const selected = catalogue.rows[0] as { service_id: string; service_name: string; area_id: string; area_name: string } | undefined;
      if (!selected) throw new HttpError(400, "INVALID_SERVICE_OR_AREA", "Choose an available service and neighbourhood.");

      const description = input.description || selected.service_name;
      const inserted = await client.query(
        `INSERT INTO service_requests
           (customer_id, service_id, area_id, task_title, description, address_snapshot, preferred_window, scheduled_at, status)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, 'matching')
         RETURNING id, service_id, area_id, task_title, description, address_snapshot, preferred_window, scheduled_at, status, created_at`,
        [actor.id, selected.service_id, selected.area_id, description.slice(0, 54), description,
          JSON.stringify({ address: input.address, area: selected.area_name }), input.preferredWindow, input.scheduledAt ?? null],
      );
      const request = inserted.rows[0];
      await client.query(
        `INSERT INTO request_status_events (request_id, from_status, to_status, actor_id, reason_code)
         VALUES ($1, NULL, 'matching', $2, 'customer_request_created')`,
        [request.id, actor.id],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, action, resource_type, resource_id, reason_code)
         VALUES ($1, 'request.created', 'service_request', $2, 'customer_submission')`,
        [actor.id, request.id],
      );
      await client.query(
        `INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
         VALUES ('request.created', 'service_request', $1, $2::jsonb)`,
        [request.id, JSON.stringify({ requestId: request.id, customerId: actor.id, serviceId: request.service_id, areaId: request.area_id })],
      );
      const body = { data: { ...request, serviceName: selected.service_name, area: selected.area_name } };
      await client.query(
        `UPDATE idempotency_keys SET response_body = $1::jsonb, response_status = 201 WHERE actor_id = $2 AND route_key = 'POST:/v1/requests' AND idempotency_key = $3`,
        [JSON.stringify(body), actor.id, key],
      );
      return { body, status: 201, replay: false };
    });
    res.status(result.status).json(result.body);
  });

  router.get("/", async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const result = await pool.query(
      `SELECT r.id, r.service_id, s.name AS service_name, r.task_title, r.description,
              r.area_id, a.name AS area, r.address_snapshot, r.preferred_window,
              r.scheduled_at, r.status, r.created_at, r.updated_at
         FROM service_requests r
         JOIN services s ON s.id = r.service_id JOIN areas a ON a.id = r.area_id
        WHERE r.customer_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
      [actor.id],
    );
    res.json({ data: result.rows });
  });

  router.get("/:requestId", async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const result = await pool.query(
      `SELECT r.id, r.service_id, s.name AS service_name, r.task_title, r.description,
              r.area_id, a.name AS area, r.address_snapshot, r.preferred_window,
              r.scheduled_at, r.status, r.created_at, r.updated_at
         FROM service_requests r
         JOIN services s ON s.id = r.service_id JOIN areas a ON a.id = r.area_id
        WHERE r.id = $1 AND r.customer_id = $2`,
      [req.params.requestId, actor.id],
    );
    const request = result.rows[0];
    if (!request) throw new HttpError(404, "REQUEST_NOT_FOUND", "This request could not be found.");
    const events = await pool.query(
      `SELECT from_status, to_status, reason_code, created_at
         FROM request_status_events WHERE request_id = $1 ORDER BY created_at`,
      [req.params.requestId],
    );
    res.json({ data: { ...request, timeline: events.rows } });
  });

  router.post("/:requestId/cancel", async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const reason = z.object({ reason: z.string().trim().max(300).optional() }).parse(req.body ?? {});
    const cancelled = await withTransaction(pool, async (client) => {
      const found = await client.query(
        `SELECT id, status FROM service_requests WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
        [req.params.requestId, actor.id],
      );
      const request = found.rows[0] as { id: string; status: string } | undefined;
      if (!request) throw new HttpError(404, "REQUEST_NOT_FOUND", "This request could not be found.");
      if (!customerCanCancel(request.status as Parameters<typeof customerCanCancel>[0])) {
        throw new HttpError(409, "REQUEST_CANNOT_BE_CANCELLED", "This request has progressed too far to cancel here. Contact support for help.");
      }
      await client.query("UPDATE service_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1", [request.id]);
      await client.query("UPDATE request_offers SET status = 'withdrawn', responded_at = now() WHERE request_id = $1 AND status = 'offered'", [request.id]);
      await client.query("UPDATE assignments SET status = 'cancelled', ended_at = now() WHERE request_id = $1 AND ended_at IS NULL", [request.id]);
      await client.query(
        `INSERT INTO request_status_events (request_id, from_status, to_status, actor_id, reason_code)
         VALUES ($1, $2::request_status, 'cancelled', $3, $4)`,
        [request.id, request.status, actor.id, reason.reason ?? "customer_cancelled"],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, action, resource_type, resource_id, reason_code)
         VALUES ($1, 'request.cancelled', 'service_request', $2, $3)`,
        [actor.id, request.id, reason.reason ?? "customer_cancelled"],
      );
      await client.query(
        `INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
         VALUES ('request.cancelled', 'service_request', $1, $2::jsonb)`,
        [request.id, JSON.stringify({ requestId: request.id, customerId: actor.id })],
      );
      return { id: request.id, status: "cancelled" };
    });
    res.json({ data: cancelled });
  });

  return router;
}

