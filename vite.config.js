import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/hokada/",
  plugins: [
    react(),
    VitePWA({
      manifest: false,
      registerType: "autoUpdate",
      workbox: {
        // Terms/Privacy are plain pages, not app routes.
        navigateFallbackDenylist: [/\/(terms|privacy)\.html$/],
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
});
