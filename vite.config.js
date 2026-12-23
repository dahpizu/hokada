import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
import { VitePWA } from "vite-plugin-pwa";

// Shown in the app so we can tell which version a phone is running.
const BUILD_LABEL = new Date().toLocaleString("en-GB", {
  timeZone: "Africa/Lagos",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});


// Security policy for the app pages: only our own code, our database, our API
// and the few services the app really uses (map search, map tiles, fonts,
// Cloudflare's robot check) may load. Blocks injected scripts.
function securityPolicy(mode) {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const origin = (value) => {
    try {
      return new URL(value).origin;
    } catch {
      return "";
    }
  };
  const supabase = origin(env.VITE_SUPABASE_URL);
  const api = origin(env.VITE_PAYMENT_API_URL);
  const cloudflare = "https://challenges.cloudflare.com";
  const connect = ["'self'", supabase, supabase.replace(/^https:/, "wss:"), api, "https://photon.komoot.io", cloudflare]
    .filter(Boolean)
    .join(" ");
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${cloudflare}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src ${connect}`,
    `frame-src 'self' ${cloudflare}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "hokada-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" },
    ],
  };
}

export default defineConfig(({ mode }) => ({
  base: "/",
  define: { __APP_BUILD__: JSON.stringify(BUILD_LABEL) },
  plugins: [
    securityPolicy(mode),
    react(),
    VitePWA({
      manifest: false,
      registerType: "autoUpdate",
      // src/lib/serviceWorker.js registers it (one per app on Android, so
      // notifications show as the app and not as Chrome).
      injectRegister: false,
      workbox: {
        // Terms/Privacy are plain pages, not app routes.
        navigateFallbackDenylist: [/\/(terms|privacy|track)\.html(\?|#|$)/],
        // Push notification handlers live in public/push-sw.js.
        importScripts: ["push-sw.js"],
      },
      includeAssets: [
        "hokada-icon.svg",
        "hokada-rider-icon.svg",
        "hokada-rider-icon-180.png",
        "hokada-rider-icon-192.png",
        "hokada-rider-icon-512.png",
        "hokada-admin-icon.svg",
        "hokada-admin-icon-180.png",
        "hokada-admin-icon-192.png",
        "hokada-admin-icon-512.png"
      ]
    })
  ]
}));
