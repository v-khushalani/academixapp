// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    plugins: [
      VitePWA({
        // Static assets only; student records, pages and API responses are never cached.
        manifest: false,
        injectRegister: null, // src/lib/pwa-register.ts is the only registrar
        registerType: "autoUpdate",
        filename: "sw.js",
        // Vercel's final static folder differs from the editor/Cloudflare output.
        outDir: process.env["VERCEL"] === "1" ? ".vercel/output/static" : "dist/client",
        devOptions: { enabled: false },
        workbox: {
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          globPatterns: ["**/*.css"],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === "navigate",
              handler: "NetworkOnly",
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && /^\/assets\/[^/]+-[a-zA-Z0-9_-]{8,}\.(js|css|woff2)$/.test(url.pathname),
              handler: "CacheFirst",
              options: { cacheName: "academix-assets", expiration: { maxEntries: 200 } },
            },
          ],
        },
      }),
    ],
  },
});
