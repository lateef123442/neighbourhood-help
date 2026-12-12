import pg from "pg";
import { env } from "../config/env.js";

const { Pool } = pg;
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 1,
  idleTimeoutMillis: 10_000,
  allowExitOnIdle: true,
  connectionTimeoutMillis: 5_000,
  ssl: env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  application_name: "neighbourhood-help-api",
});

pool.on("error", (error) => {
  // Do not print connection strings or request data in process logs.
  console.error("Unexpected PostgreSQL pool error", error.message);
});

