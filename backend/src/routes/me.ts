import { Router } from "express";
import type { Pool } from "pg";
import { authenticate } from "../middleware/authenticate.js";
import { HttpError } from "../lib/http-error.js";

export function createMeRouter(pool: Pool): Router {
  const router = Router();
  router.use(authenticate(pool));
  router.get("/", async (req, res) => {
    const actor = req.actor;
    if (!actor) throw new HttpError(401, "AUTH_REQUIRED", "Sign in to continue.");
    const result = await pool.query(
      `SELECT u.id, u.email, u.phone_e164, u.email_verified_at, u.phone_verified_at,
              cp.display_name, a.name AS default_area,
              hp.public_name AS helper_public_name, hp.specialty, hp.availability_state,
              hp.approval_state, hp.photo_check_state
         FROM users u
         LEFT JOIN customer_profiles cp ON cp.user_id = u.id
         LEFT JOIN areas a ON a.id = cp.default_area_id
         LEFT JOIN helper_profiles hp ON hp.user_id = u.id
        WHERE u.id = $1 AND u.status = 'active'`,
      [actor.id],
    );
    const user = result.rows[0];
    if (!user) throw new HttpError(404, "USER_NOT_FOUND", "Your account could not be found.");
    res.json({ data: { ...user, roles: actor.roles } });
  });
  return router;
}

