// After sign-up, this device keeps a random code (also saved on the new
// account) so it can sign itself in once the email link is tapped, even when
// the link opens in another browser.
const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

const keyFor = (app) => `hokada.signup-wait.${app}`;

export function newSignupNonce() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function saveSignupWait(app, wait) {
  try {
    window.localStorage.setItem(keyFor(app), JSON.stringify({ ...wait, at: Date.now() }));
  } catch {
    // Private mode: the person signs in by hand.
  }
}

export function loadSignupWait(app) {
  try {
    const wait = JSON.parse(window.localStorage.getItem(keyFor(app)));
    if (!wait?.userId || !wait?.nonce || Date.now() - wait.at > MAX_AGE_MS) return null;
    return wait;
  } catch {
    return null;
  }
}

export function clearSignupWait(app) {
  try {
    window.localStorage.removeItem(keyFor(app));
  } catch {
    // Nothing saved.
  }
}

// { confirmed, signIn, tokenHash } or null when the check failed.
export async function checkSignupWait(wait) {
  try {
    const response = await fetch(`${API_URL}/api/auth/signup-wait`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: wait.userId, nonce: wait.nonce }),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

// Riders: sign in straight after creating the account. { tokenHash } or null.
export async function riderQuickStart(wait) {
  try {
    const response = await fetch(`${API_URL}/api/auth/rider-start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: wait.userId, nonce: wait.nonce }),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}
