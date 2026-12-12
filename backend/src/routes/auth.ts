import { Router } from "express";
import type { Pool, PoolClient } from "pg";
import argon2 from "argon2";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { z } from "zod";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";
import { withTransaction } from "../db/transaction.js";
import { emailDeliveryConfigured, sendVerificationEmail } from "../services/email.js";
import { authenticate } from "../middleware/authenticate.js";

const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).optional(),
  password: z.string().min(8).max(128),
  area: z.string().trim().min(1).max(80).optional(),
  address: z.string().trim().max(300).optional(),
});
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
const verifySchema = z.object({ email: emailSchema, token: z.string().trim().min(20).max(100) });
const refreshSchema = z.object({ refreshToken: z.string().min(40).max(200) });

const jwtSecret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

async function createSession(client: PoolClient, userId: string, familyId: string = randomUUID()) {
  const sessionId = randomUUID();
  const refreshToken = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  await client.query(
    `INSERT INTO sessions (id, user_id, family_id, refresh_token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [sessionId, userId, familyId, tokenHash(refreshToken), expiresAt],
  );
  const accessToken = await new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(jwtSecret);
  return { accessToken, refreshToken, tokenType: "Bearer", expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
}

async function makeVerificationToken(client: PoolClient, userId: string) {
  const token = randomBytes(32).toString("base64url");
  await client.query(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '30 minutes')`,
    [userId, tokenHash(token)],
  );
  return token;
}

export function createAuthRouter(pool: Pool): Router {
  const router = Router();

  router.post("/register", async (req, res) => {
    const input = registerSchema.parse(req.body);
    if (env.NODE_ENV === "production" && !emailDeliveryConfigured()) {
      throw new HttpError(503, "EMAIL_DELIVERY_NOT_CONFIGURED", "Account registration is temporarily unavailable. Please try again later.");
    }
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
    let created: { id: string; email: string; name: string; token: string };
    try {
      created = await withTransaction(pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO users (email, email_normalized, phone_e164, password_hash, status)
           VALUES ($1, $1, $2, $3, 'pending_verification')
           RETURNING id, email`,
          [input.email, input.phone ?? null, passwordHash],
        );
        const user = inserted.rows[0] as { id: string; email: string };
        await client.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'customer')", [user.id]);
        let areaId: string | null = null;
        if (input.area) {
          const areaResult = await client.query("SELECT id FROM areas WHERE lower(name) = lower($1) AND active = true", [input.area]);
          areaId = areaResult.rows[0]?.id ?? null;
        }
        await client.query(
          "INSERT INTO customer_profiles (user_id, display_name, default_area_id) VALUES ($1, $2, $3)",
          [user.id, input.name, areaId],
        );
        await client.query("INSERT INTO notification_preferences (user_id) VALUES ($1)", [user.id]);
        if (input.address && areaId) {
          await client.query("INSERT INTO customer_addresses (customer_id, address_line, area_id, is_default) VALUES ($1, $2, $3, true)", [user.id, input.address, areaId]);
        }
        const token = await makeVerificationToken(client, user.id);
        await client.query(
          `INSERT INTO audit_events (actor_id, action, resource_type, resource_id, reason_code)
           VALUES ($1, 'account.registered', 'user', $1, 'customer_registration')`,
          [user.id],
        );
        return { id: user.id, email: user.email, name: input.name, token };
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email address already exists.");
      }
      throw error;
    }

    if (emailDeliveryConfigured()) {
      try { await sendVerificationEmail(created.email, created.name, created.token); }
      catch { res.status(202).json({ data: { user: { id: created.id, email: created.email, name: created.name }, verificationRequired: true, delivery: "pending" } }); return; }
      res.status(201).json({ data: { user: { id: created.id, email: created.email, name: created.name }, verificationRequired: true, delivery: "sent" } });
      return;
    }
    // Development-only convenience; never return a verification token in production.
    res.status(201).json({ data: { user: { id: created.id, email: created.email, name: created.name }, verificationRequired: true, delivery: "development", developmentVerificationToken: created.token } });
  });

  router.post("/verify-email", async (req, res) => {
    const input = verifySchema.parse(req.body);
    const digest = tokenHash(input.token);
    const verified = await withTransaction(pool, async (client) => {
      const result = await client.query(
        `SELECT t.id AS token_id, u.id AS user_id
           FROM email_verification_tokens t JOIN users u ON u.id = t.user_id
          WHERE u.email_normalized = $1 AND t.token_hash = $2
            AND t.consumed_at IS NULL AND t.expires_at > now()
            AND u.status = 'pending_verification'
          FOR UPDATE OF t, u`,
        [input.email, digest],
      );
      const row = result.rows[0] as { token_id: string; user_id: string } | undefined;
      if (!row) throw new HttpError(400, "INVALID_OR_EXPIRED_VERIFICATION", "This verification code is invalid or has expired.");
      await client.query("UPDATE email_verification_tokens SET consumed_at = now() WHERE id = $1", [row.token_id]);
      await client.query("UPDATE users SET status = 'active', email_verified_at = now(), updated_at = now() WHERE id = $1", [row.user_id]);
      await client.query(
        `INSERT INTO audit_events (actor_id, action, resource_type, resource_id, reason_code)
         VALUES ($1, 'account.email_verified', 'user', $1, 'email_verification')`,
        [row.user_id],
      );
      return { userId: row.user_id };
    });
    res.json({ data: { verified: true, userId: verified.userId } });
  });

  router.post("/resend-verification", async (req, res) => {
    const input = z.object({ email: emailSchema }).parse(req.body);
    const result = await pool.query(
      `SELECT id, email FROM users WHERE email_normalized = $1 AND status = 'pending_verification'`,
      [input.email],
    );
    const user = result.rows[0] as { id: string; email: string } | undefined;
    if (!user) { res.json({ data: { accepted: true } }); return; }
    const token = await withTransaction(pool, async (client) => makeVerificationToken(client, user.id));
    if (emailDeliveryConfigured()) {
      try { await sendVerificationEmail(user.email, "Neighbour", token); } catch { /* Generic response prevents account discovery. */ }
      res.json({ data: { accepted: true } });
    } else if (env.NODE_ENV !== "production") {
      res.json({ data: { accepted: true, developmentVerificationToken: token } });
    } else {
      res.json({ data: { accepted: true } });
    }
  });

  router.post("/login", async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await pool.query(
      `SELECT id, email, password_hash, status FROM users
        WHERE email_normalized = $1 AND deleted_at IS NULL`,
      [input.email],
    );
    const user = result.rows[0] as { id: string; email: string; password_hash: string; status: string } | undefined;
    const passwordValid = user ? await argon2.verify(user.password_hash, input.password).catch(() => false) : false;
    if (!user || !passwordValid) throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    if (user.status === "pending_verification") throw new HttpError(403, "EMAIL_NOT_VERIFIED", "Verify your email address before signing in.");
    if (user.status !== "active") throw new HttpError(403, "ACCOUNT_RESTRICTED", "This account cannot sign in. Contact support for help.");
    const tokens = await withTransaction(pool, async (client) => createSession(client, user.id));
    res.json({ data: { user: { id: user.id, email: user.email }, ...tokens } });
  });

  router.post("/refresh", async (req, res) => {
    const input = refreshSchema.parse(req.body);
    const digest = tokenHash(input.refreshToken);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT s.id, s.user_id, s.family_id, s.expires_at, s.revoked_at, u.status
           FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.refresh_token_hash = $1 FOR UPDATE OF s`,
        [digest],
      );
      const session = result.rows[0] as { id: string; user_id: string; family_id: string; expires_at: Date; revoked_at: Date | null; status: string } | undefined;
      if (!session) {
        await client.query("ROLLBACK");
        throw new HttpError(401, "INVALID_REFRESH_TOKEN", "Your session has expired. Sign in again.");
      }
      if (session.revoked_at || new Date(session.expires_at).getTime() <= Date.now() || session.status !== "active") {
        await client.query("UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE family_id = $1", [session.family_id]);
        await client.query("COMMIT");
        throw new HttpError(401, "REFRESH_TOKEN_REUSED_OR_EXPIRED", "Your session has expired. Sign in again.");
      }
      await client.query("UPDATE sessions SET revoked_at = now(), last_used_at = now() WHERE id = $1", [session.id]);
      const tokens = await createSession(client, session.user_id, session.family_id);
      const latest = await client.query("SELECT id FROM sessions WHERE refresh_token_hash = $1", [tokenHash(tokens.refreshToken)]);
      await client.query("UPDATE sessions SET replaced_by_session_id = $2 WHERE id = $1", [session.id, latest.rows[0].id]);
      await client.query("COMMIT");
      res.json({ data: tokens });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  router.post("/logout", authenticate(pool), async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    await pool.query("UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 AND user_id = $2", [actor.sessionId, actor.id]);
    res.json({ data: { signedOut: true } });
  });

  return router;
}

