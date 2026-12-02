const DEFAULT_API_ORIGIN = "http://localhost:4000";

// NEXT_PUBLIC_API_URL is the backend origin. Tolerate a trailing "/api" too —
// older deploy docs said to include it, which produced "/api/api/..." 404s.
export const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_ORIGIN)
  .replace(/\/+$/, "")
  .replace(/\/api$/, "");
export const API_BASE_URL = `${API_ORIGIN}/api`;

// Without a custom domain (e.g. app on *.vercel.app, API on *.up.railway.app)
// the browser treats the API as a different site and never sends the
// SameSite=strict refresh cookie, so every reload logs the user out. With
// NEXT_PUBLIC_AUTH_VIA_PROXY=true, /api/auth/* calls go to this app's own
// origin and next.config.ts rewrites them to BACKEND_URL, which keeps the
// auth cookies first-party. Everything else still goes straight to the API
// (Bearer token), so uploads and streaming avoid proxy limits.
export const AUTH_VIA_PROXY = process.env.NEXT_PUBLIC_AUTH_VIA_PROXY === "true";
export const AUTH_BASE_URL = AUTH_VIA_PROXY ? "/api" : API_BASE_URL;
