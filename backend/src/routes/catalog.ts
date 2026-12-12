import { Router } from "express";
import type { Pool } from "pg";

export function createCatalogRouter(pool: Pool): Router {
  const router = Router();
  router.get("/services", async (_req, res) => {
    const result = await pool.query("SELECT id, name, description, icon FROM services WHERE active = true ORDER BY name");
    res.json({ data: result.rows });
  });
  router.get("/areas", async (_req, res) => {
    const result = await pool.query("SELECT id, name FROM areas WHERE active = true ORDER BY name");
    res.json({ data: result.rows });
  });
  return router;
}

