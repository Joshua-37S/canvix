import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

// ─────────────────────────────────────────────────────────────────
// Security headers + CSP baseline (v0.12.1, roadmap H3 — see
// research/V0118-ROADMAP-RESEARCH.md §5.1). One static source of
// truth in next.config: every deploy target (Vercel, Cloudflare
// Workers via OpenNext, Netlify, Node standalone) serves these on
// every route — pages and API handlers alike.
//
// CSP ships as Report-Only on purpose: it documents the policy the
// app needs today (Google Fonts, data:/blob: images, blob: workers)
// without risking a regression on a renderer we have not audited.
// Review the browser-console violation reports for ~a week, then
// flip to enforcement (README → “Security notes” has the path).
// The plugin serve route (v0.13, P1) will NOT use this baseline —
// it gets the strict per-manifest CSP drafted in
// src/lib/security/plugin-csp.ts.
// ─────────────────────────────────────────────────────────────────
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  // dev needs eval for HMR; wasm+blob workers are the background
  // remover; inline is Next's hydration scripts (nonce-based CSP is
  // the enforcement-time upgrade, tracked with P1)
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: blob: https://fonts.gstatic.com",
  // stock-photo providers may return remote URLs; data: covers AI
  // thumbnails, blob: covers canvas exports
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  // connect-src (v0.26 AI-tools fix): the two remote hosts are load-bearing
  // for the AI image tools —
  //   - https://staticimgly.com — the on-device BG-Remover engine downloads
  //     its ONNX model from there on first use (a CSP block makes the
  //     removal hang forever with "Loading model…")
  //   - https://images.pexels.com + https://pixabay.com — stock photos are
  //     inserted by remote URL; the AI tools (brush eraser, magic eraser,
  //     upscale, alt-text) fetch those bytes client-side to build dataURLs
  "connect-src 'self' blob: data: https://staticimgly.com https://images.pexels.com https://pixabay.com",
  "worker-src 'self' blob:",
  // embed cards (YouTube, Maps, …) frame out over TLS; enforcement
  // will tighten this to the embed allowlist
  "frame-src https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  // Browsers ignore HSTS over plain HTTP, so self-hosters behind
  // http:// are unaffected by definition — the header only starts
  // counting once the host is served over TLS (reverse proxy,
  // platform, or tunnel).
  { key: "Strict-Transport-Security", value: "max-age=15552000; includeSubDomains" },
  // Canvix uses none of these; explicitly off.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
];

// v0.29.1: build identity, baked in at build time. The VPS runs the
// standalone server as plain `node` — npm_package_version is absent
// there, which is why the admin panel's version showed "unknown".
// Next inlines these `env` values into both server and client bundles.
const pkgVersion = (() => {
  try { return JSON.parse(readFileSync("package.json", "utf8")).version ?? "dev"; }
  catch { return "dev"; }
})();
const buildCommit = (() => {
  try { return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); }
  catch { return "nogit"; }
})();
const buildTime = new Date().toISOString();
const nextConfig: NextConfig = {
  env: {
    CANVIX_APP_VERSION: String(pkgVersion),
    CANVIX_BUILD_COMMIT: buildCommit,
    CANVIX_BUILD_TIME: buildTime,
  },
  output: "standalone",
  async headers() {
    return [
      {
        // every route class — landing/editor pages, API routes, SSE
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  typescript: {
    // v0.6.1: strict again — the codebase typechecks clean; keep it that way.
    ignoreBuildErrors: false,
  },
  // v0.12.2 (H4): strict mode re-enabled. It was disabled in the
  // pre-accounts era (double-invoked effects broke the first collab
  // prototype); the v0.12 codebase now tolerates it — the full
  // Playwright suite passes unchanged under double-invoked effects
  // on the dev server (one ERR_CONNECTION_REFUSED infra flake,
  // green on re-run). This surfaces effect-cleanup bugs early
  // instead of in production remounts.
  reactStrictMode: true,
  // Keep libSQL's native addon intact in a standalone build. Sharp is
  // loaded dynamically by the MCP export route and needs a trace pin.
  serverExternalPackages: ["@prisma/adapter-libsql", "@libsql/client", "libsql"],
  outputFileTracingIncludes: {
    "/*": ["./node_modules/@libsql/*/*.node"],
    "/api/mcp": ["./node_modules/sharp/**/*"],
  },
};

export default nextConfig;
