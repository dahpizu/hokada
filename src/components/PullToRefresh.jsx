import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

const TRIGGER = 72; // px of pull needed to reload
const MAX_PULL = 110;

// Drags that start here belong to the element, not to the page.
const IGNORE_SELECTOR = [
  ".leaflet-container",
  "input",
  "textarea",
  "select",
  "[role='dialog']",
  "[data-no-pull]",
].join(",");

function startsInsideScrolledArea(target) {
  for (let node = target; node && node !== document.body; node = node.parentElement) {
    if (node.scrollTop > 0) return true;
  }
  return false;
}

// Fetch the newest service worker (the app's cached code) before reloading,
// so a pull always lands on the latest version.
async function updateThenReload() {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.update();
      const worker = registration.installing || registration.waiting;
      if (worker) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 6000);
          worker.addEventListener("statechange", () => {
            if (worker.state === "activated" || worker.state === "redundant") {
              clearTimeout(timer);
              resolve();
            }
          });
          // vite-plugin-pwa activates new workers straight away; this is
          // only a nudge if one is still waiting.
          worker.postMessage?.({ type: "SKIP_WAITING" });
        });
      }
    }
  } catch {
    // Offline or no service worker: a normal reload is still useful.
  }
  window.location.reload();
}

export default function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef(null);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    function onTouchStart(event) {
      if (refreshingRef.current || event.touches.length !== 1 || window.scrollY > 0) return;
      const target = event.target;
      if (target.closest?.(IGNORE_SELECTOR) || startsInsideScrolledArea(target)) return;
      start.current = { y: event.touches[0].clientY, x: event.touches[0].clientX };
    }

    function onTouchMove(event) {
      if (!start.current) return;
      const dy = event.touches[0].clientY - start.current.y;
      const dx = Math.abs(event.touches[0].clientX - start.current.x);
      if (window.scrollY > 0 || dy <= 0 || dx > dy) {
        start.current = null;
        pullRef.current = 0;
        setPull(0);
        return;
      }
      // Resistance: the indicator moves slower than the finger.
      const distance = Math.min(MAX_PULL, dy * 0.5);
      pullRef.current = distance;
      setPull(distance);
    }

    function onTouchEnd() {
      if (!start.current) return;
      start.current = null;
      if (pullRef.current >= TRIGGER * 0.75) {
        refreshingRef.current = true;
        setRefreshing(true);
        setPull(TRIGGER * 0.75);
        updateThenReload();
      } else {
        setPull(0);
      }
      pullRef.current = 0;
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, []);

  if (pull === 0 && !refreshing) return null;

  const ready = pull >= TRIGGER * 0.75;
  return (
    <div
      className={`pull-refresh ${ready ? "ready" : ""} ${refreshing ? "refreshing" : ""}`}
      style={{ transform: `translate(-50%, ${pull}px)`, opacity: Math.min(1, pull / 40) }}
      role="status"
      aria-live="polite"
      aria-label={refreshing ? "Updating HOKADA" : ready ? "Release to update" : "Pull to update"}
    >
      <RefreshCw size={20} style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }} />
    </div>
  );
}
