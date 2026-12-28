// Tells HOKADA someone opened the app, for the admin "Visitors" list.
// Sends: which app, a random id kept on this device, the screen, whether it's
// installed on the home screen, and the site that linked here. Once per
// 30 minutes per app, and again when someone signs in.

const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");
const VISITOR_KEY = "hokada-visitor-id";
const SAME_VISIT_MS = 30 * 60 * 1000;

function visitorId() {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

function referrerHost() {
  try {
    return document.referrer ? new URL(document.referrer).hostname : "";
  } catch {
    return "";
  }
}

// A visit only counts once someone touches the app (tap, scroll, typing).
// iPhone wakes and even reloads paused Home Screen apps in the background
// (e.g. when HOKADA Admin opens and updates) and tells them they're on
// screen; nobody touches those, so they never log a visit.
const USED_RECENTLY_MS = 60 * 1000;
let lastUse = 0;
const waitingForUse = new Set();
if (typeof window !== "undefined") {
  const used = (event) => {
    if (event && event.isTrusted === false) return;
    lastUse = Date.now();
    for (const resolve of [...waitingForUse]) resolve();
    waitingForUse.clear();
  };
  for (const name of ["pointerdown", "touchstart", "keydown", "wheel"]) {
    window.addEventListener(name, used, { capture: true, passive: true });
  }
}
function whenUsed() {
  if (Date.now() - lastUse < USED_RECENTLY_MS && document.visibilityState === "visible") return Promise.resolve();
  return new Promise((resolve) => waitingForUse.add(resolve));
}

export async function trackVisit(app, client) {
  const id = visitorId();
  if (!id) return;
  await whenUsed();
  let token = null;
  let userId = "";
  try {
    let { data } = (await client?.auth.getSession()) || {};
    // An app reopened after a while can hold an expired sign-in; refresh it
    // first, or the visit is saved without knowing who it was.
    const expiresAt = Number(data?.session?.expires_at || 0) * 1000;
    if (data?.session && expiresAt && expiresAt < Date.now() + 60 * 1000) {
      ({ data } = await client.auth.refreshSession());
    }
    token = data?.session?.access_token || null;
    userId = data?.session?.user?.id || "";
  } catch {
    // Not signed in.
  }
  const marker = `hokada-visit-${app}`;
  try {
    const last = JSON.parse(sessionStorage.getItem(marker) || "null");
    if (last && last.userId === userId && Date.now() - last.at < SAME_VISIT_MS) return;
    sessionStorage.setItem(marker, JSON.stringify({ userId, at: Date.now() }));
  } catch {
    // Private mode: send anyway; the server skips repeats.
  }
  const base = import.meta.env.BASE_URL.replace(/\/+$/, "");
  const page = window.location.pathname.startsWith(base) ? window.location.pathname.slice(base.length) : window.location.pathname;
  const installed = Boolean(
    window.matchMedia?.("(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)").matches ||
      window.navigator.standalone
  );
  try {
    await fetch(`${API_URL}/api/visit`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({
        app,
        visitorId: id,
        page,
        installed,
        referrerHost: referrerHost(),
        from: new URLSearchParams(window.location.search).get("from") || undefined,
      }),
    });
  } catch {
    // Counting visits must never get in the way.
  }
}

// Count a visit again when the installed app is brought back to the front
// (phones keep it open in the background for days). trackVisit waits for a
// tap, scroll or key press, so iPhone briefly waking paused apps doesn't
// count. Repeats within 30 minutes are skipped above.
export function trackVisitsOnReturn(app, client) {
  const onVisible = () => {
    if (document.visibilityState === "visible") trackVisit(app, client);
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => document.removeEventListener("visibilitychange", onVisible);
}
