import { useEffect, useState } from "react";
import { Bell, BellRing, Share, SquarePlus, X } from "lucide-react";
import { enablePush, pushAvailable, pushState } from "../lib/push";

const COPY = {
  customer: "Know the moment a rider accepts, arrives or delivers.",
  rider: "Hear about new jobs, customer messages and payments, even when the app is closed.",
  admin: "Get new orders, new riders and money tasks straight away.",
};

// "Turn on notifications" card. It only appears when this phone hasn't
// allowed notifications yet. If they are already allowed it never shows and
// quietly keeps this phone registered for the signed-in account.
export default function NotificationPrompt({ app, apiRequest, className = "" }) {
  const dismissKey = `hokada-push-dismissed-${app}`;
  const [state, setState] = useState(() => pushState());
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(dismissKey) === "1");

  useEffect(() => {
    let cancelled = false;

    if (pushState() === "granted") {
      // Already allowed: never show the card. Register this phone (no prompt
      // appears once permission is granted) so notifications keep arriving.
      setSubscribed(true);
      enablePush(app, apiRequest).catch(() => {});
      return undefined;
    }

    pushAvailable().then((ok) => {
      if (cancelled) return;
      setAvailable(ok);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [app, apiRequest]);

  if (!ready || !available || subscribed || dismissed || state === "unsupported") return null;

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
          <div>
            On iPhone, first add HOKADA to your Home Screen:
            <ol className="ios-install-steps">
              <li>
                Tap{" "}
                <b className="ios-share-chip">
                  <Share size={15} aria-hidden="true" /> Share
                </b>{" "}
                in Safari (the square with an arrow, at the bottom of the screen; top right on iPad).
              </li>
              <li>
                Scroll down and tap{" "}
                <b className="ios-share-chip">
                  <SquarePlus size={15} aria-hidden="true" /> Add to Home Screen
                </b>
                .
              </li>
              <li>Open HOKADA from your Home Screen and turn notifications on.</li>
            </ol>
          </div>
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
