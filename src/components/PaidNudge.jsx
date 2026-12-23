import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { enablePush, isInstalled, pushAvailable, pushState } from "../lib/push";
import { openGetApp } from "../lib/getApp";

// Right after paying is when people most want updates, so ask then
// (once per order):
// - on a phone's browser: get the app (iPhones can only get notifications
//   from the Home Screen app);
// - in the app (or a computer) with notifications not on yet: turn them on.
const PHONE = typeof navigator !== "undefined" && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "");
const seenKey = (id) => `hokada-paid-nudge-${id}`;

export default function PaidNudge({ deliveryId, apiRequest }) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!deliveryId) return undefined;
    try {
      if (localStorage.getItem(seenKey(deliveryId))) return undefined;
    } catch {
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      const mark = () => {
        try {
          localStorage.setItem(seenKey(deliveryId), "1");
        } catch {
          // Fine: may ask again.
        }
      };
      if (PHONE && !isInstalled()) {
        mark();
        openGetApp("Get the app to know the moment a rider accepts your order and when they arrive.");
        return;
      }
      if (pushState() !== "default" || !(await pushAvailable()) || cancelled) return;
      mark();
      setShow(true);
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [deliveryId]);

  if (!show) return null;

  async function turnOn() {
    setBusy(true);
    setError("");
    try {
      await enablePush("customer", apiRequest);
      setShow(false);
    } catch (enableError) {
      setError(enableError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="permission-primer" role="dialog" aria-modal="true" aria-labelledby="paid-nudge-title">
      <div className="permission-primer-card">
        <span className="permission-primer-icon">
          <BellRing size={28} />
        </span>
        <h2 id="paid-nudge-title">Know when your rider arrives</h2>
        <p>Turn on notifications and HOKADA will tell you when a rider accepts your order, arrives and delivers, even with the app closed.</p>
        {error && <p className="notify-error">{error}</p>}
        <button type="button" className="permission-primer-go" onClick={turnOn} disabled={busy}>
          {busy ? "Turning on…" : "Turn on notifications"}
        </button>
        <button type="button" className="permission-primer-alt" onClick={() => setShow(false)}>
          Not now
        </button>
      </div>
    </div>
  );
}
