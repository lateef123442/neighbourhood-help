import type { RequestHandler } from "express";
import type { Pool } from "pg";
import { jwtVerify } from "jose";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";

export interface Actor {
  id: string;
  sessionId: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request { actor?: Actor; }
  }
}

const jwtSecret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export function authenticate(pool: Pool): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.header("Authorization");
      if (!header?.startsWith("Bearer ")) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
      const token = header.slice(7).trim();
      if (!token) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
      const { payload } = await jwtVerify(token, jwtSecret, { algorithms: ["HS256"] });
      if (typeof payload.sub !== "string" || typeof payload.sid !== "string") {
        throw new HttpError(401, "INVALID_ACCESS_TOKEN", "Your session is invalid. Sign in again.");
      }
      const session = await pool.query(
        `SELECT s.user_id, u.status
           FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.id = $1 AND s.user_id = $2
            AND s.revoked_at IS NULL AND s.expires_at > now()
            AND u.status = 'active' AND u.deleted_at IS NULL`,
        [payload.sid, payload.sub],
      );
      if (!session.rowCount) throw new HttpError(401, "SESSION_EXPIRED", "Your session has expired. Sign in again.");
      const roleResult = await pool.query("SELECT role FROM user_roles WHERE user_id = $1", [payload.sub]);
      req.actor = { id: payload.sub, sessionId: payload.sid, roles: roleResult.rows.map((row: { role: string }) => row.role) };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...allowed: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.actor) return next(new HttpError(401, "AUTH_REQUIRED", "Sign in to continue."));
    if (!allowed.some((role) => req.actor?.roles.includes(role))) {
      return next(new HttpError(403, "FORBIDDEN", "You do not have permission to perform this action."));
    }
    next();
  };
}

