import { useEffect, useRef, useState } from "react";
import { CheckCircle2, RefreshCw, Sparkles } from "lucide-react";

const CHECK_EVERY_MS = 30 * 60 * 1000;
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
    getRegistration().then((registration) => {
      if (!registration) return;
      if (registration.waiting && hadController) onNewVersion();
      registration.update().catch(() => {});
      timer = setInterval(() => registration.update().catch(() => {}), CHECK_EVERY_MS);
    });
    return () => {
      sw.removeEventListener("controllerchange", onNewVersion);
      clearInterval(timer);
    };
  }, []);

  async function tap() {
    if (state === "checking") return;
    if (newVersion.current) {
      window.location.reload();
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
      <span className="app-update-short">{state === "idle" ? "Update?" : state === "done" ? "Up to date ✓" : label}</span>
    </button>
  );
}
