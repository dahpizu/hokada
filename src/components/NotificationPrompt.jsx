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
// Closing the card only hides it for a while: riders need job alerts, so
// they're asked again the next day; admins after 3 days; customers on
// their next visit.
// (Older versions hid it forever, so a stored "1" counts as expired.)
// Customers: asked again on every visit (closing it hides it until they
// next open HOKADA).
const HIDE_FOR_MS = { rider: 20 * 60 * 60 * 1000, customer: 3 * 24 * 60 * 60 * 1000, admin: 3 * 24 * 60 * 60 * 1000 };
const UNTIL_NEXT_VISIT = new Set(["customer"]);
function hiddenUntilLater(key, app) {
  if (UNTIL_NEXT_VISIT.has(app)) {
    try {
      return Boolean(sessionStorage.getItem(key));
    } catch {
      return false;
    }
  }
  const at = Number(localStorage.getItem(key));
  return at > 1 && Date.now() - at < (HIDE_FOR_MS[app] || HIDE_FOR_MS.customer);
}
// Quiet sign-up retries when notifications are already allowed.
const RETRY_DELAYS_MS = [3000, 10000, 30000];
const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");

export default function NotificationPrompt({ app, apiRequest, className = "", message = "", urgent = false }) {
  const dismissKey = `hokada-push-dismissed-${app}`;
  const [state, setState] = useState(() => pushState());
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  // Allowed on the phone, but signing it up with HOKADA kept failing.
  const [connectFailed, setConnectFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dismissed, setDismissed] = useState(() => hiddenUntilLater(dismissKey, app));

  useEffect(() => {
    let cancelled = false;

    if (pushState() === "granted") {
      // Already allowed: sign this phone up with HOKADA quietly (no prompt
      // appears once permission is granted). It can fail, e.g. on a slow first
      // start, so try again a few times and whenever the app comes back to
      // the screen. If it still fails, show the card so one tap can fix it.
      let attempt = 0;
      let timer;
      let done = false;
      const tryRegister = () => {
        enablePush(app, apiRequest)
          .then(() => {
            done = true;
            if (!cancelled) setSubscribed(true);
          })
          .catch((registerError) => {
            if (cancelled) return;
            if (attempt < RETRY_DELAYS_MS.length) {
              timer = window.setTimeout(tryRegister, RETRY_DELAYS_MS[attempt]);
              attempt += 1;
              return;
            }
            setConnectFailed(true);
            setError(registerError?.message || "");
            setAvailable(true);
            setReady(true);
          });
      };
      const onVisible = () => {
        if (document.visibilityState !== "visible" || done || cancelled) return;
        window.clearTimeout(timer);
        attempt = 0;
        tryRegister();
      };
      tryRegister();
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisible);
      };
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
    try {
      if (UNTIL_NEXT_VISIT.has(app)) sessionStorage.setItem(dismissKey, "1");
      else localStorage.setItem(dismissKey, String(Date.now()));
    } catch {
      // Private mode: it just shows again.
    }
    setDismissed(true);
  }

  async function turnOn() {
    setBusy(true);
    setError("");
    try {
      await enablePush(app, apiRequest);
      setConnectFailed(false);
      setSubscribed(true);
    } catch (enableError) {
      setError(enableError.message);
      setState(pushState());
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`notify-card ${urgent ? "notify-card-urgent" : ""} ${className}`} aria-live="polite">
      <button type="button" className="notify-close" onClick={dismiss} aria-label="Not now">
        <X size={16} />
      </button>
      <div className="notify-icon">
        <BellRing size={20} />
      </div>
      <div className="notify-text">
        <strong>
          {connectFailed ? "Notifications aren't connected" : urgent ? "Notifications are off" : "Turn on notifications"}
        </strong>
        {connectFailed ? (
          <span>This phone allows HOKADA notifications, but it couldn't connect to HOKADA. Tap Fix now to try again.</span>
        ) : state === "install-first" ? (
          <div>
            On iPhone, first add HOKADA to your Home Screen:
            <ol className="ios-install-steps">
              <li>
                Tap{" "}
                <b className="ios-share-chip">
                  <Share size={15} aria-hidden="true" /> Share
                </b>{" "}
                in Safari.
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
          IS_ANDROID ? (
            <div>
              Notifications are blocked on this phone. To allow them:
              <ol className="ios-install-steps">
                <li>
                  In the installed app: press and hold the HOKADA icon → <b>App info</b> → <b>Notifications</b> → turn on.
                </li>
                <li>
                  In Chrome: tap <b>⋮</b> → <b>Settings</b> → <b>Site settings</b> → <b>Notifications</b> → <b>hokada.ng</b> →{" "}
                  <b>Allow</b>.
                </li>
                <li>Then close HOKADA and open it again.</li>
              </ol>
            </div>
          ) : (
            <span>Notifications are blocked. Allow them for HOKADA in your phone’s settings, then reload.</span>
          )
        ) : (
          <span>{message || COPY[app]}</span>
        )}
        {error && <span className="notify-error">{error}</span>}
      </div>
      {state !== "install-first" && state !== "denied" && (
        <button type="button" className="notify-button" onClick={turnOn} disabled={busy}>
          <Bell size={16} />
          {busy ? "Connecting…" : connectFailed ? "Fix now" : "Turn on"}
        </button>
      )}
    </section>
  );
}
