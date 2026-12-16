import { useEffect, useRef, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import { supabase } from "../lib/supabase";

const SHOW_FOR_MS = 12000;

// A short two-note chime, made in the browser (no sound file to download).
function chime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const context = new AudioContext();
    [880, 1320].forEach((frequency, index) => {
      const start = context.currentTime + index * 0.16;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.32);
    });
    setTimeout(() => context.close(), 1000);
  } catch {
    // Sound is a nice-to-have; the banner still shows.
  }
}

function describe(message) {
  const text = String(message || "").trim();
  if (text.startsWith("❌")) return { title: "An item isn't available", tone: "warning" };
  if (text.startsWith("🔄")) return { title: "Your rider replaced an item", tone: "info" };
  return { title: "New message from your rider", tone: "info" };
}

// While the customer has HOKADA open, rider messages (including "this item
// isn't available") pop up at the top with a sound and a vibration, and the
// tab title flashes if they're looking at another tab.
export default function LiveAlerts({ customerId, onOpen }) {
  const [alert, setAlert] = useState(null);
  const hideTimer = useRef(null);
  const onOpenRef = useRef(onOpen);

  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    if (!supabase || !customerId) return undefined;

    // Row-level security only delivers messages on this customer's orders.
    const channel = supabase
      .channel(`customer-alerts:${customerId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "delivery_messages" },
        (payload) => {
          const row = payload.new;
          if (!row || row.sender_type === "customer") return;
          const { title, tone } = describe(row.message);
          setAlert({ id: row.id, deliveryId: row.delivery_id, title, body: row.message, tone });
          chime();
          navigator.vibrate?.([180, 80, 180]);
          clearTimeout(hideTimer.current);
          hideTimer.current = setTimeout(() => setAlert(null), SHOW_FOR_MS);
        }
      )
      .subscribe();

    return () => {
      clearTimeout(hideTimer.current);
      supabase.removeChannel(channel);
    };
  }, [customerId]);

  // Flash the tab title when the page is in the background.
  useEffect(() => {
    if (!alert || !document.hidden) return undefined;
    const original = document.title;
    let flip = false;
    const timer = setInterval(() => {
      flip = !flip;
      document.title = flip ? `💬 ${alert.title}` : original;
    }, 1000);
    const restore = () => {
      if (!document.hidden) {
        clearInterval(timer);
        document.title = original;
      }
    };
    document.addEventListener("visibilitychange", restore);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", restore);
      document.title = original;
    };
  }, [alert]);

  if (!alert) return null;

  return (
    <div className={`live-alert tone-${alert.tone}`} role="alert">
      <button
        type="button"
        className="live-alert-main"
        onClick={() => {
          setAlert(null);
          onOpenRef.current?.(alert.deliveryId);
        }}
      >
        <span className="live-alert-icon">
          <MessageCircle size={20} />
        </span>
        <span className="live-alert-text">
          <strong>{alert.title}</strong>
          <span>{alert.body}</span>
          <small>Tap to open</small>
        </span>
      </button>
      <button type="button" className="live-alert-close" aria-label="Dismiss" onClick={() => setAlert(null)}>
        <X size={18} />
      </button>
    </div>
  );
}
