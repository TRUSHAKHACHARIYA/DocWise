import { buildApp } from "./app";
import { env } from "./config/env";
import { initWorker } from "./services/queue";
import * as Sentry from "@sentry/node";

if (env.SENTRY_DSN) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: 0.2,
  });
}

const app = buildApp({
    logger: true,
    bodyLimit: 50 * 1024 * 1024,
    // Railway (and Vercel, when auth is proxied) sit in front of the API;
    // without this every request's req.ip is the proxy's, so all users
    // would share one rate-limit bucket.
    trustProxy: true
});

const start = async () => {
    try {
        // Set RUN_WORKER=false when documents are processed by a separate
        // service (src/worker.ts), so large files can't slow the API down.
        const worker = env.RUN_WORKER ? initWorker() : null;
        // Railway sends SIGTERM on every deploy: finish open requests and hand
        // unfinished documents back to the queue instead of dying mid-write.
        const shutdown = async () => {
            setTimeout(() => process.exit(0), 8000).unref();
            await Promise.allSettled([app.close(), worker?.close()]);
            process.exit(0);
        };
        process.once("SIGTERM", shutdown);
        process.once("SIGINT", shutdown);
        await app.listen({ port: env.PORT, host: '0.0.0.0' });
        console.log(`🚀 Server running on port ${env.PORT}`);
    } catch (err) {
        app.log.error(err);
        process.exit(1);
    }
};

start();
