import "../config/env.js";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { pool } from "./pool.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(here, "../../migrations");

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query("CREATE SCHEMA IF NOT EXISTS private");
    await client.query(`CREATE TABLE IF NOT EXISTS private.schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const filenames = (await readdir(migrationsDirectory)).filter((name) => name.endsWith(".sql")).sort();
    for (const filename of filenames) {
      const alreadyApplied = await client.query("SELECT 1 FROM private.schema_migrations WHERE filename = $1", [filename]);
      if (alreadyApplied.rowCount) continue;
      const sql = await readFile(path.join(migrationsDirectory, filename), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO private.schema_migrations (filename) VALUES ($1)", [filename]);
        await client.query("COMMIT");
        console.info(`Applied database migration: ${filename}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
    console.info("Database migrations are up to date.");
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch(async (error: unknown) => {
  console.error("Database migration failed", error instanceof Error ? error.message : "Unknown error");
  await pool.end();
  process.exitCode = 1;
});

