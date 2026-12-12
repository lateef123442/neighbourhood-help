import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import { createApp } from "./app.js";

const app = createApp(pool);
const server = app.listen(env.PORT, "0.0.0.0", () => {
  console.info(`Neighbourhood Help API listening on port ${env.PORT}`);
});

async function shutdown(signal: string) {
  console.info(`Received ${signal}; shutting down API.`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

