import * as Sentry from '@sentry/node';
import http from 'http';
import { env } from './config/env';
import { initWorker } from './services/queue';

// Processes documents only, as its own service next to the API (which then
// runs with RUN_WORKER=false). See "Separate worker" in docs/DEPLOYMENT_GUIDE.md.
if (env.SENTRY_DSN) Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });

const worker = initWorker();

// Railway checks /healthz before it switches to a new version.
const health = http.createServer((_req, res) => {
  const ok = worker.isRunning();
  res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify({ ok }));
}).listen(env.PORT, '0.0.0.0');

const shutdown = async () => {
  setTimeout(() => process.exit(0), 8000).unref();
  health.close();
  await worker.close().catch(() => {});
  process.exit(0);
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
