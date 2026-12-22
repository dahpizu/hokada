import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MapPin, Package, ShoppingBasket, X } from "lucide-react";
import { pickupLabel } from "../../../shared/errandStops.js";

// A pop-up the moment a new job shows up for an online rider (with a buzz and
// a short tone where the phone allows), so nobody misses it while on another
// tab or looking away. Each job pops up once.
function buzz() {
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch {
    // No vibration on this phone.
  }
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    const context = new Audio();
    [0, 0.22].forEach((at) => {
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.frequency.value = 880;
      volume.gain.setValueAtTime(0.0001, context.currentTime + at);
      volume.gain.exponentialRampToValueAtTime(0.25, context.currentTime + at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + at + 0.18);
      tone.connect(volume).connect(context.destination);
      tone.start(context.currentTime + at);
      tone.stop(context.currentTime + at + 0.2);
    });
    window.setTimeout(() => context.close().catch(() => {}), 800);
  } catch {
    // Sound blocked until the rider taps the screen: the pop-up still shows.
  }
}

function shortPlace(address) {
  return String(address || "").split(",").slice(0, 2).join(",").trim() || "Drop-off";
}

export default function RiderJobAlert({ job, onView }) {
  const seen = useRef(new Set());
  const [shown, setShown] = useState(null);

  useEffect(() => {
    if (!job?.id || seen.current.has(job.id)) return;
    seen.current.add(job.id);
    setShown(job);
    buzz();
  }, [job]);

  // The job was taken or cancelled: close the pop-up.
  useEffect(() => {
    if (shown && job?.id !== shown.id) setShown(null);
  }, [job, shown]);

  if (!shown) return null;
  const errand = shown.delivery_kind === "errand";
  const km = Number(shown.distance_km);

  return createPortal(
    <div className="rider-job-alert-backdrop" role="dialog" aria-modal="true" aria-labelledby="rider-job-alert-title">
      <section className="rider-job-alert">
        <button type="button" className="rider-job-alert-close" onClick={() => setShown(null)} aria-label="Close">
          <X size={18} />
        </button>
        <span className="rider-job-alert-icon" aria-hidden="true">
          {errand ? <ShoppingBasket size={30} /> : <Package size={30} />}
        </span>
        <h2 id="rider-job-alert-title">{errand ? "New shopping job 🛒" : "New delivery job 📦"}</h2>
        {km > 0 && <p className="rider-job-alert-km">{km.toFixed(1)} km trip</p>}
        <ul className="rider-job-alert-route">
          <li>
            <MapPin size={16} aria-hidden="true" />
            <span>
              <small>{errand ? "Shop" : "Pickup"}</small>
              {shortPlace(pickupLabel(shown))}
            </span>
          </li>
          <li>
            <MapPin size={16} aria-hidden="true" />
            <span>
              <small>Drop-off</small>
              {shortPlace(shown.dropoff_address)}
            </span>
          </li>
        </ul>
        <button
          type="button"
          className="rider-job-alert-view"
          onClick={() => {
            setShown(null);
            onView();
          }}
        >
          See the job
        </button>
      </section>
    </div>,
    document.body
  );
}
