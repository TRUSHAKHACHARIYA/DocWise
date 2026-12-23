import Fastify, { FastifyRequest } from "fastify";
import { randomUUID } from "crypto";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import underPressure from "@fastify/under-pressure";
import cookie from "@fastify/cookie";
import csrf from "@fastify/csrf-protection";
import * as Sentry from "@sentry/node";
import { z } from "zod";
import { env } from "./config/env";
import { prisma } from "./utils/prisma";
import { verifyAccessToken } from "./utils/auth";
import { authRoutes } from "./routes/auth";
import { documentRoutes } from "./routes/documents";
import { chatRoutes } from "./routes/chat";
import { billingRoutes } from "./routes/billing";
import { webhookRoutes } from "./routes/webhooks";
import { userRoutes } from "./routes/user";
import { adminRoutes } from "./routes/admin";
import { apiKeyRoutes } from "./routes/apiKeys";
import { feedbackRoutes } from "./routes/feedback";
import { folderRoutes } from "./routes/folders";
import { notificationRoutes } from "./routes/notifications";
import { workspaceRoutes } from "./routes/workspaces";

type HttpMetricEntry = {
  count: number;
  totalMs: number;
  maxMs: number;
};

const httpMetrics = new Map<string, HttpMetricEntry>();

function recordRequestMetric(route: string, method: string, statusCode: number, durationMs: number) {
  const bucket = Math.floor(statusCode / 100);
  const key = `${method.toUpperCase()} ${route} ${bucket}xx`;
  const existing = httpMetrics.get(key) ?? { count: 0, totalMs: 0, maxMs: 0 };
  existing.count += 1;
  existing.totalMs += durationMs;
  existing.maxMs = Math.max(existing.maxMs, durationMs);
  httpMetrics.set(key, existing);
}

/** Runs before authentication, so the caller is identified from the token itself. */
function rateLimitKey(req: FastifyRequest): string {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ") && !header.startsWith("Bearer dw_")) {
    try {
      return `user:${verifyAccessToken(header.slice(7)).userId}`;
    } catch {
      // invalid or expired: count it against the IP
    }
  }
  return req.ip;
}

export const buildApp = (opts = {}) => {
  const app = Fastify(opts);

  app.register(helmet, {
    contentSecurityPolicy: false,
  });

  // Counted in memory, per signed-in user (or per IP when signed out). The app
  // polls while open (notifications, document progress), so normal use alone
  // is several hundred requests in 15 minutes. Sensitive auth routes set
  // their own, much lower limits.
  app.register(rateLimit, {
    max: 1000,
    timeWindow: "15 minutes",
    keyGenerator: rateLimitKey,
  });

  app.register(cookie, {
    secret: env.JWT_ACCESS_SECRET,
    parseOptions: {}
  });

  app.register(csrf, {
    cookieOpts: { signed: true, path: '/' },
    getToken: (req) => req.headers['x-csrf-token'] as string
  });

  app.register(underPressure, {
    maxEventLoopDelay: 1000,
    maxHeapUsedBytes: 1024 * 1024 * 1024,
    exposeStatusRoute: true,
  });

  const allowedOrigins = env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : [env.FRONTEND_URL];

  app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }

      if (env.NODE_ENV !== "production" && origin.startsWith("http://localhost:")) {
        return callback(null, true);
      }

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      // Answer without CORS headers: the browser blocks it. (Passing an error
      // here turned every such request into a 500.)
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "PUT", "POST", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "x-csrf-token", "x-request-id"],
  });

  app.addHook("onRequest", async (request, reply) => {
    const requestId = (request.headers["x-request-id"] as string | undefined) ?? randomUUID();
    request.headers["x-request-id"] = requestId;
    reply.header("x-request-id", requestId);
    (request as any).__startedAt = Date.now();
  });

  app.addHook("onResponse", async (request, reply) => {
    const startedAt = (request as any).__startedAt ?? Date.now();
    const durationMs = Date.now() - startedAt;
    reply.header("x-response-time-ms", String(durationMs));

    const route = request.routeOptions.url || request.url || "unknown";
    recordRequestMetric(route, request.method, reply.statusCode, durationMs);
  });

  app.setErrorHandler((error: any, request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        error: "Validation Error",
        details: error.flatten().fieldErrors,
      });
    }

    if (error.statusCode) {
      return reply.code(error.statusCode).send({ error: error.message });
    }

    // No-op unless SENTRY_DSN is set (see server.ts).
    Sentry.captureException(error);
    request.log.error(error);
    return reply.code(500).send({ error: "Internal Server Error" });
  });

  app.register(authRoutes, { prefix: "/api/auth" });
  app.register(documentRoutes, { prefix: "/api/documents" });
  app.register(chatRoutes, { prefix: "/api/chat" });
  app.register(billingRoutes, { prefix: "/api/billing" });
  app.register(webhookRoutes, { prefix: "/api/webhooks" });
  app.register(userRoutes, { prefix: "/api/user" });
  app.register(adminRoutes, { prefix: "/api/admin" });
  app.register(apiKeyRoutes, { prefix: "/api/keys" });
  app.register(feedbackRoutes, { prefix: "/api/feedback" });
  app.register(folderRoutes, { prefix: "/api/folders" });
  app.register(notificationRoutes, { prefix: "/api/notifications" });
  app.register(workspaceRoutes, { prefix: "/api/workspaces" });

  // Maintenance mode: everything except health checks, auth, public
  // settings and payment webhooks answers 503 for non-admins.
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0];
    if (!path.startsWith("/api/") || /^\/api\/(auth|settings\/public|webhooks)(\/|$)/.test(path)) return;
    const { getSettings } = await import("./services/systemSettings");
    let settings;
    try {
      settings = await getSettings();
    } catch {
      return; // never take the app down because settings couldn't be read
    }
    if (!settings.maintenanceMode) return;
    const header = request.headers.authorization;
    if (header?.startsWith("Bearer ") && !header.startsWith("Bearer dw_")) {
      try {
        if (verifyAccessToken(header.slice(7)).role === "ADMIN") return;
      } catch {
        // fall through: not a valid admin token
      }
    }
    return reply.code(503).send({ error: settings.maintenanceMessage, code: "MAINTENANCE" });
  });

  // Registered as a plugin so the rate limiter, which loads first, applies.
  app.register(async (app) => {
    app.get("/", async () => {
      return { message: "DocWise API running" };
    });

    // Public switches the frontend needs before login (sign-up form, banner).
    app.get("/api/settings/public", async () => {
      const { getSettings } = await import("./services/systemSettings");
      const s = await getSettings();
      return { signupsEnabled: s.signupsEnabled, maintenanceMode: s.maintenanceMode, maintenanceMessage: s.maintenanceMode ? s.maintenanceMessage : null };
    });

    app.get("/healthz", { config: { rateLimit: false } }, async () => {
      return { ok: true, ts: new Date().toISOString() };
    });

    app.get("/readyz", { config: { rateLimit: false } }, async (_request, reply) => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return reply.send({ ok: true });
      } catch (error) {
        app.log.error(error);
        return reply.code(503).send({ ok: false });
      }
    });

    // Deep checks of every external service (storage, vector index, AI, ...).
    // Exercises real writes, so it is rate limited. ?llm=1 also asks the chat
    // model for a one-word reply (uses a little quota).
    app.get("/readyz/deep", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
      const { runDiagnostics } = await import("./services/diagnostics");
      const includeLlm = (request.query as { llm?: string })?.llm === "1";
      const result = await runDiagnostics({ includeLlm });
      return reply.code(result.ok ? 200 : 503).send(result);
    });

    app.get("/metrics", async (_request, reply) => {
      const rendered = Array.from(httpMetrics.entries())
        .map(([key, metric]) => {
          const avgMs = metric.count > 0 ? metric.totalMs / metric.count : 0;
          return `${key} count=${metric.count} avg_ms=${avgMs.toFixed(2)} max_ms=${metric.maxMs.toFixed(2)}`;
        })
        .join("\n");

      reply.header("content-type", "text/plain; charset=utf-8");
      return reply.send(rendered || "no_metrics_yet");
    });
  });

  return app;
};
