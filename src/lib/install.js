// Android/Chrome lets a web app show its own "Install" button: the browser
// fires `beforeinstallprompt`, and calling prompt() on that event opens the
// real install dialog. The event can fire before the app's code has loaded,
// so this module is imported first thing in main.jsx to catch it.
// (iPhone Safari has no such event; there the customer must use Safari's
// own Share button → Add to Home Screen.)

let deferredPrompt = null;
const listeners = new Set();

function notify() {
  for (const listener of listeners) listener(Boolean(deferredPrompt));
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notify();
  });
}

export function canInstall() {
  return Boolean(deferredPrompt);
}

export function onInstallAvailable(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Opens the browser's install dialog. Resolves true if the user accepted.
export async function promptInstall() {
  if (!deferredPrompt) return false;
  const event = deferredPrompt;
  deferredPrompt = null;
  notify();
  await event.prompt();
  const choice = await event.userChoice.catch(() => null);
  return choice?.outcome === "accepted";
}
