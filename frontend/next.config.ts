import type { NextConfig } from "next";
const withPWA = require("next-pwa")({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  skipWaiting: true,
  // Next doesn't serve this file; one 404 in the precache list stops the
  // whole service worker from installing.
  buildExcludes: [/app-build-manifest\.json$/],
  // Loaded only when a PDF needs them; not worth 200 downloads per visitor.
  publicExcludes: ["!pdfjs/**/*"],
  // The defaults also cache API answers, which hold private documents and
  // chats and would outlive a logout.
  runtimeCaching: require("next-pwa/cache").filter(
    (rule: { options: { cacheName: string } }) => !["apis", "cross-origin"].includes(rule.options.cacheName)
  ),
});

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // See AUTH_VIA_PROXY in src/lib/apiConfig.ts: forwards auth calls to the
  // backend so its cookies stay on this app's domain.
  async rewrites() {
    const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");
    return backend ? [{ source: "/api/auth/:path*", destination: `${backend}/api/auth/:path*` }] : [];
  },
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default withPWA(nextConfig);
