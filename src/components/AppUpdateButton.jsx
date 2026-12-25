import { useEffect, useRef, useState } from "react";
import { CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { updateThenReload } from "../lib/serviceWorker";

// Look for a new version every minute and whenever the app is opened again.
// (A check only compares one small file, about 1.6 KB, so it costs almost no data.)
const CHECK_EVERY_MS = 60 * 1000;
// A ready update installs itself after this long without taps or typing.
const QUIET_MS = 20 * 1000;
// A tap never spins longer than this, even on a slow or dropped connection.
const CHECK_LIMIT_MS = 6000;
// Whatever happens (a browser that never answers, an error), the spinner stops here.
const HARD_STOP_MS = 10000;

function withinLimit(promise) {
  return Promise.race([
    Promise.resolve(promise).catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, CHECK_LIMIT_MS)),
  ]);
}

async function getRegistration() {
  if (typeof navigator === "undefined" || !navigator.serviceWorker) return null;
  try {
    return (await navigator.serviceWorker.getRegistration()) || null;
  } catch {
    return null;
  }
}

/*
 * Typing into a form marks the page "in use" until the form is sent or an
 * order is placed, so an automatic update never wipes what someone typed.
 * (A fresh open of the app always gets the newest version anyway.)
 */
let typedSinceSubmit = false;
let lastInteraction = Date.now();
if (typeof window !== "undefined") {
  const touch = () => {
    lastInteraction = Date.now();
  };
  window.addEventListener("input", () => {
    typedSinceSubmit = true;
    touch();
  }, true);
  window.addEventListener("submit", () => {
    typedSinceSubmit = false;
  }, true);
  // An order placed (now tracking it) means the booking form is done.
  window.addEventListener("hashchange", () => {
    if (/^#\/(track|orders)\//.test(window.location.hash)) typedSinceSubmit = false;
  });
  ["pointerdown", "keydown", "scroll", "touchstart"].forEach((name) =>
    window.addEventListener(name, touch, { passive: true, capture: true })
  );
}

function safeToReload() {
  if (typedSinceSubmit) return false;
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
  // Camera open (rider photos) or a card payment window.
  if (document.querySelector("video")) return false;
  if (document.querySelector('iframe[src*="paystack"]')) return false;
  return true;
}

/*
 * "Check for updates" pill: tap to refresh the page's data and check for a newer
 * version of the app. When a newer version has downloaded, it turns into
 * "Update" and a tap loads it, so nobody is stuck on an old copy.
 */
export default function AppUpdateButton({ onRefresh, className = "" }) {
  const [state, setState] = useState("idle"); // idle | checking | done | available
  const newVersion = useRef(false);

  useEffect(() => {
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
    if (!sw) return undefined;
    const hadController = Boolean(sw.controller);
    // The app's service worker takes over as soon as a new version installs.
    const onNewVersion = () => {
      if (!hadController) return;
      newVersion.current = true;
      setState("available");
    };
    sw.addEventListener("controllerchange", onNewVersion);
    let timer;
    let registration = null;
    const check = () => registration?.update().catch(() => {});
    // Install a ready update at a moment nobody will lose anything.
    const applyIfSafe = (quietEnough) => {
      if (!newVersion.current || !safeToReload()) return;
      if (document.visibilityState === "hidden" || quietEnough || Date.now() - lastInteraction > QUIET_MS) {
        void updateThenReload();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        // Just opened again: update before they start tapping, then look for newer.
        applyIfSafe(true);
        check();
      } else {
        applyIfSafe(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", check);
    const quietTimer = setInterval(() => applyIfSafe(false), 10000);
    getRegistration().then((found) => {
      registration = found;
      if (!registration) return;
      if (registration.waiting && hadController) onNewVersion();
      check();
      timer = setInterval(check, CHECK_EVERY_MS);
    });
    return () => {
      sw.removeEventListener("controllerchange", onNewVersion);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", check);
      clearInterval(timer);
      clearInterval(quietTimer);
    };
  }, []);

  async function tap() {
    if (state === "checking") return;
    if (newVersion.current) {
      setState("checking");
      void updateThenReload();
      return;
    }
    setState("checking");
    const finish = (next) => {
      setState((current) => (current === "checking" ? next : current));
      if (next === "done") {
        setTimeout(() => setState((current) => (current === "done" ? "idle" : current)), 3000);
      }
    };
    const hardStop = setTimeout(() => finish(newVersion.current ? "available" : "done"), HARD_STOP_MS);
    try {
      const registration = await withinLimit(getRegistration());
      await withinLimit(
        Promise.allSettled([
          Promise.resolve().then(() => onRefresh?.()),
          Promise.resolve().then(() => registration?.update()),
        ])
      );
      // Give a just-found version a moment to install and take over.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      if (newVersion.current || registration?.waiting || registration?.installing) {
        newVersion.current = true;
        finish("available");
        return;
      }
      finish("done");
    } catch {
      finish("done");
    } finally {
      clearTimeout(hardStop);
    }
  }

  const label =
    state === "available"
      ? "Update now"
      : state === "checking"
        ? "Checking…"
        : state === "done"
          ? "You’re up to date ✓"
          : "Check for updates";
  const Icon = state === "available" ? Sparkles : state === "done" ? CheckCircle2 : RefreshCw;

  return (
    <button
      type="button"
      className={`app-update-button ${state} ${className}`}
      onClick={tap}
      aria-label={state === "available" ? "A new version is ready. Tap to update." : "Refresh and check for updates"}
    >
      <Icon size={15} className={state === "checking" ? "spin" : ""} />
      <span className="app-update-full">{label}</span>
      <span className="app-update-mid">{state === "idle" ? "Check updates" : state === "done" ? "Up to date ✓" : label}</span>
      <span className="app-update-short">{state === "idle" ? "Refresh" : state === "done" ? "Up to date ✓" : label}</span>
    </button>
  );
}
