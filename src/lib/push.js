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
      // A first start on slow data can take a while to get ready.
      setTimeout(() => reject(new Error("HOKADA is still starting up. Wait a moment and try again.")), 20000)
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
