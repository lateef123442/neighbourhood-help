import express, { type ErrorRequestHandler, type Express } from "express";
import type { Pool } from "pg";
import cors from "cors";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { ZodError } from "zod";
import { corsOrigins } from "./config/env.js";
import { HttpError } from "./lib/http-error.js";
import { createAuthRouter } from "./routes/auth.js";
import { createMeRouter } from "./routes/me.js";
import { createCatalogRouter } from "./routes/catalog.js";
import { createRequestsRouter } from "./routes/requests.js";
import { createHelperApplicationsRouter } from "./routes/helper-applications.js";

export function createApp(pool: Pool): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin)) return callback(null, true);
      return callback(new HttpError(403, "ORIGIN_NOT_ALLOWED", "This app origin is not allowed."));
    },
  }));
  app.use(express.json({ limit: "256kb" }));
  app.use((req, res, next) => {
    const requestId = req.header("X-Request-Id")?.slice(0, 100) || randomUUID();
    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    next();
  });

  app.get("/health/live", (_req, res) => res.json({ status: "ok" }));
  app.get("/health/ready", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ status: "ready", database: "connected" });
  });

  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
  app.use("/v1/auth", authLimiter, createAuthRouter(pool));
  app.use("/v1/me", createMeRouter(pool));
  app.use("/v1/catalog", createCatalogRouter(pool));
  app.use("/v1/requests", createRequestsRouter(pool));
  app.use("/v1/helper-applications", createHelperApplicationsRouter(pool));

  app.use("/v1", (_req, _res, next) => next(new HttpError(404, "ROUTE_NOT_FOUND", "This API route does not exist.")));
  app.use((_req, _res, next) => next(new HttpError(404, "NOT_FOUND", "This resource could not be found.")));

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Check the submitted details and try again.", fields: error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })), requestId: res.locals.requestId } });
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: { code: error.code, message: error.message, requestId: res.locals.requestId } });
      return;
    }
    // Never include database messages, SQL or stack traces in client responses.
    console.error("Unhandled API error", { requestId: res.locals.requestId, message: error instanceof Error ? error.message : "Unknown error" });
    res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "Something went wrong. Please try again.", requestId: res.locals.requestId } });
  };
  app.use(errorHandler);
  return app;
}

