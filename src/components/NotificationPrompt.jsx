import { useEffect, useState } from "react";
import { Bell, BellRing, X } from "lucide-react";
import { enablePush, pushAvailable, pushState, refreshPush } from "../lib/push";

const COPY = {
  customer: "Know the moment a rider accepts, arrives or delivers.",
  rider: "Hear about new jobs, customer messages and payments, even when the app is closed.",
  admin: "Get new orders, new riders and money tasks straight away.",
};

// "Turn on notifications" card. Hides itself once notifications are on,
// when the phone can't do push, or when the person dismisses it.
export default function NotificationPrompt({ app, apiRequest, className = "" }) {
  const dismissKey = `hokada-push-dismissed-${app}`;
  const [state, setState] = useState(() => pushState());
  const [available, setAvailable] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(dismissKey) === "1");

  useEffect(() => {
    let cancelled = false;
    pushAvailable().then((ok) => !cancelled && setAvailable(ok));
    // Already allowed on this phone: make sure the server knows this account.
    refreshPush(app, apiRequest)
      .then((ok) => !cancelled && ok && setSubscribed(true))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [app, apiRequest]);

  if (!available || subscribed || dismissed || state === "unsupported") return null;

  function dismiss() {
    localStorage.setItem(dismissKey, "1");
    setDismissed(true);
  }

  async function turnOn() {
    setBusy(true);
    setError("");
    try {
      await enablePush(app, apiRequest);
      setSubscribed(true);
    } catch (enableError) {
      setError(enableError.message);
      setState(pushState());
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`notify-card ${className}`} aria-live="polite">
      <button type="button" className="notify-close" onClick={dismiss} aria-label="Not now">
        <X size={16} />
      </button>
      <div className="notify-icon">
        <BellRing size={20} />
      </div>
      <div className="notify-text">
        <strong>Turn on notifications</strong>
        {state === "install-first" ? (
          <span>
            On iPhone, first add HOKADA to your Home Screen: tap <b>Share</b> then <b>Add to Home Screen</b>.
            Open it from there and turn notifications on.
          </span>
        ) : state === "denied" ? (
          <span>Notifications are blocked. Allow them for this site in your phone’s settings, then reload.</span>
        ) : (
          <span>{COPY[app]}</span>
        )}
        {error && <span className="notify-error">{error}</span>}
      </div>
      {state !== "install-first" && state !== "denied" && (
        <button type="button" className="notify-button" onClick={turnOn} disabled={busy}>
          <Bell size={16} />
          {busy ? "Turning on…" : "Turn on"}
        </button>
      )}
    </section>
  );
}
