// Face ID / Touch ID / fingerprint sign-in (passkeys). See server/passkeys.js.
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");

export function passkeysSupported() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === "function"
  );
}

// What to call it on this phone or computer.
export function biometricName() {
  if (typeof navigator === "undefined") return "Face ID";
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/.test(ua)) return "Face ID";
  if (/Macintosh/.test(ua)) return navigator.maxTouchPoints > 1 ? "Face ID" : "Touch ID";
  if (/Android/.test(ua)) return "fingerprint";
  if (/Windows/.test(ua)) return "Windows Hello";
  return "Face ID";
}

export function deviceName() {
  if (typeof navigator === "undefined") return "This device";
  const ua = navigator.userAgent || "";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Android/.test(ua)) return "Android phone";
  if (/Windows/.test(ua)) return "Windows computer";
  return "This device";
}

// Remembers (per app, on this device) that Face ID was turned on or skipped.
const keyFor = (app) => `hokada.passkey.${app}`;
export function passkeyChoice(app) {
  try {
    return window.localStorage.getItem(keyFor(app));
  } catch {
    return null;
  }
}
export function savePasskeyChoice(app, choice) {
  try {
    if (choice) window.localStorage.setItem(keyFor(app), choice);
    else window.localStorage.removeItem(keyFor(app));
  } catch {
    // Private mode: they'll be asked again next time.
  }
}

// Emails that have Face ID on this device, so "Continue as …" can use it.
const EMAILS_KEY = "hokada.passkey-emails";
function faceIdEmails() {
  try {
    const list = JSON.parse(window.localStorage.getItem(EMAILS_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function hasFaceId(email) {
  return passkeysSupported() && faceIdEmails().includes(String(email || "").toLowerCase());
}
function rememberFaceId(email, on = true) {
  const key = String(email || "").toLowerCase();
  if (!key) return;
  try {
    const rest = faceIdEmails().filter((item) => item !== key);
    window.localStorage.setItem(EMAILS_KEY, JSON.stringify(on ? [key, ...rest].slice(0, 10) : rest));
  } catch {
    // Private mode: they'll type the password instead.
  }
}

function friendlyError(error, fallback) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "AbortError") return "Cancelled.";
  if (name === "InvalidStateError") return "Face ID is already on for this device.";
  return error?.message || fallback;
}

async function post(path, body, token) {
  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

// Signed in: make a passkey on this device and save it. client = the app's Supabase client.
export async function turnOnPasskey(client, app) {
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Please sign in again first.");
  const { challengeId, options } = await post("/api/passkeys/register/options", { app }, token);
  let response;
  try {
    response = await startRegistration({ optionsJSON: options });
  } catch (error) {
    throw new Error(friendlyError(error, "Face ID set-up didn't go through."));
  }
  await post("/api/passkeys/register/verify", { challengeId, response, app, deviceName: deviceName() }, token);
  savePasskeyChoice(app, "on");
  rememberFaceId(data.session.user?.email);
}

// Signed out: sign in with a passkey on this device.
export async function signInWithPasskey(client, app) {
  const { challengeId, options } = await post("/api/passkeys/login/options", {});
  let response;
  try {
    response = await startAuthentication({ optionsJSON: options });
  } catch (error) {
    throw new Error(friendlyError(error, "Face ID sign-in didn't go through."));
  }
  const { tokenHash } = await post("/api/passkeys/login/verify", { challengeId, response });
  const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error) throw new Error("Could not finish signing in. Try again.");
  savePasskeyChoice(app, "on");
  rememberFaceId(data?.user?.email || data?.session?.user?.email);
}

export async function listPasskeys(client) {
  const { data } = await client.auth.getSession();
  const response = await fetch(`${API_URL}/api/passkeys`, {
    headers: { Authorization: `Bearer ${data.session?.access_token}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not load your devices.");
  return result.passkeys || [];
}

export async function removePasskey(client, id, { lastOne = false } = {}) {
  const { data } = await client.auth.getSession();
  if (lastOne) rememberFaceId(data.session?.user?.email, false);
  const response = await fetch(`${API_URL}/api/passkeys/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${data.session?.access_token}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not remove that device.");
}
