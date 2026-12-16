// Single place that registers the static-asset service worker (/sw.js).
// Never registers in dev, inside an iframe, or on editor preview hosts; there it removes any old copy.
import { isPreviewHost } from "./pwa-policy";
const SW_PATH = "/sw.js";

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
    await navigator.serviceWorker.register(SW_PATH, { scope: "/", updateViaCache: "none" });
  } catch {
    // The online app remains usable if this browser refuses registration.
  }
}
