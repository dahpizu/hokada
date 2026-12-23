// Which service worker a page uses.
//
// Android shows a notification as coming from an installed app (HOKADA,
// HOKADA Rider) only when the service worker's scope sits inside that app's
// scope (/app/, /rider/, /admin/). One worker for the whole site ("/") makes
// Android show every notification as "Chrome · hokada.ng". So on Android
// each app gets its own worker. Everywhere else (iPhone, computers) one
// worker for the whole site, as before: it works there and changing it would
// make iPhones ask for notifications again.

export const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");

export function appScope(pathname = window.location.pathname) {
  const path = pathname.replace(/^\/hokada(?=\/)/, "");
  if (/^\/rider(\/|$)/.test(path)) return "/rider/";
  if (/^\/admin(\/|$)/.test(path)) return "/admin/";
  if (/^\/app(\/|$)/.test(path)) return "/app/";
  return null;
}

// null = this page needs no worker (Android, outside the apps).
export function workerScope() {
  return IS_ANDROID ? appScope() : "/";
}

export function registerWorker() {
  const scope = workerScope();
  if (!scope || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register("/sw.js", { scope }).catch(() => null);
}

// The whole-site worker from before, if this phone still has one.
export async function oldSiteWideWorker() {
  if (!IS_ANDROID || !("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration("/").catch(() => null);
  return registration && registration.scope === `${window.location.origin}/` ? registration : null;
}
