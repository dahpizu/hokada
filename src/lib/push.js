// Turning on web push notifications for the customer, rider or admin app.

const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");

export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isInstalled() {
  return window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

// "unsupported" | "install-first" | "denied" | "default" | "granted"
export function pushState() {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isInstalled() ? "install-first" : "unsupported";
  return Notification.permission;
}

let publicKeyPromise;
function getPublicKey() {
  publicKeyPromise ??= fetch(`${API_URL}/api/push/public-key`)
    .then((response) => (response.ok ? response.json() : {}))
    .then((data) => data.publicKey || null)
    .catch(() => {
      publicKeyPromise = undefined;
      return null;
    });
  return publicKeyPromise;
}

function keyToBytes(base64url) {
  const padded = `${base64url}${"=".repeat((4 - (base64url.length % 4)) % 4)}`
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

export async function pushAvailable() {
  return Boolean(await getPublicKey());
}

async function registration() {
  // The service worker is only registered in the built app.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Notifications need the installed app. Reload and try again.")), 8000)
    ),
  ]);
}

export async function existingSubscription() {
  if (pushState() !== "granted") return null;
  const worker = await registration().catch(() => null);
  return worker ? worker.pushManager.getSubscription() : null;
}

// Ask permission (must run from a tap), subscribe, and tell the server.
export async function enablePush(app, apiRequest) {
  const publicKey = await getPublicKey();
  if (!publicKey) throw new Error("Notifications aren't available yet.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications are blocked. Allow them for this site in your phone's settings.");
  }

  const worker = await registration();
  let subscription = await worker.pushManager.getSubscription();
  if (!subscription) {
    subscription = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyToBytes(publicKey),
    });
  }

  await apiRequest("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({ app, subscription: subscription.toJSON() }),
  });
  return subscription;
}

// Re-send an existing subscription, e.g. after signing in on this phone.
export async function refreshPush(app, apiRequest) {
  if (!(await getPublicKey())) return false;
  const subscription = await existingSubscription();
  if (!subscription) return false;
  await apiRequest("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({ app, subscription: subscription.toJSON() }),
  });
  return true;
}
