// Single place that registers the offline service worker (/sw.js).
// Never registers in dev, inside an iframe, or on editor preview hosts; there it removes any old copy.
const SW_PATH = "/sw.js";

function isPreviewHost(host: string): boolean {
  const label = host.split(".")[0] ?? "";
  const lovableDomain =
    host.endsWith(".lovable.app") || host.endsWith(".gpt-eng.com") || host.endsWith(".gptengineer.run");
  if (lovableDomain && /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(label)) return true;
  if (lovableDomain && /^project--.+-dev$/.test(label)) return true;
  if (host === "lovableproject.com" || host.endsWith(".lovableproject.com")) return true;
  if (host === "lovableproject-dev.com" || host.endsWith(".lovableproject-dev.com")) return true;
  if (host === "beta.lovable.dev" || host.endsWith(".beta.lovable.dev")) return true;
  return false;
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function unregisterAppWorkers(): Promise<void> {
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(
    regs
      .filter((r) => {
        const url = r.active?.scriptURL ?? r.waiting?.scriptURL ?? r.installing?.scriptURL ?? "";
        return url.endsWith(SW_PATH);
      })
      .map((r) => r.unregister()),
  );
}

export async function registerAppServiceWorker(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const host = window.location.hostname.toLowerCase();
  const off = new URLSearchParams(window.location.search).get("sw") === "off";
  const refused = !import.meta.env.PROD || inIframe() || isPreviewHost(host) || off;

  try {
    if (refused) {
      await unregisterAppWorkers();
      return;
    }
    const registration = await navigator.serviceWorker.register(SW_PATH, { scope: "/" });
    // Keep the page the visitor is on available for the next offline open.
    try {
      const cache = await caches.open(`workbox-runtime-${registration.scope}`);
      const path = window.location.pathname;
      if (!(await cache.match(path))) await cache.add(path);
    } catch {
      // Best effort only.
    }
  } catch {
    // Offline support is optional; the app works without it.
  }
}
