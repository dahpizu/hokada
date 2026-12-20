import { useEffect, useState } from "react";

const TIPS = [
  "Revving the engine…",
  "Dodging Lagos traffic…",
  "Finding the fastest route…",
  "Strapping on the helmet…",
  "Almost there…",
];

function Wheel({ x }) {
  return (
    <g className="hl-wheel" style={{ transformOrigin: `${x}px 56px` }}>
      <circle cx={x} cy="56" r="11" className="hl-tyre" />
      <circle cx={x} cy="56" r="3" className="hl-hub" />
      <path d={`M${x - 9} 56h18M${x} 47v18`} className="hl-spoke" />
    </g>
  );
}

// Each app has its own colours: customer navy, rider orange, admin night blue.
function appTheme() {
  if (typeof window === "undefined") return "customer";
  const { pathname, search } = window.location;
  if (/\/rider(\/|$)/.test(pathname)) return "rider";
  if (/\/admin(\/|$)/.test(pathname) || new URLSearchParams(search).get("app") === "admin") return "admin";
  return "customer";
}

// HOKADA's waiting animation: a rider on the road while things load.
// full: fills the screen (app start). Otherwise it sits inside a page.
export default function HokadaLoader({ message, full = false, compact = false }) {
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTip((index) => (index + 1) % TIPS.length), full ? 1500 : 2200);
    return () => window.clearInterval(timer);
  }, [full]);

  return (
    <div
      className={`hokada-loader hl-${appTheme()}${full ? " full" : ""}${compact ? " compact" : ""}`}
      role="status"
      aria-live="polite"
    >
      <div className="hl-scene" aria-hidden="true">
        <span className="hl-speed hl-speed-1" />
        <span className="hl-speed hl-speed-2" />
        <span className="hl-speed hl-speed-3" />
        <svg className="hl-bike" viewBox="0 0 124 72" width="124" height="72">
          <g className="hl-bounce">
            <rect x="14" y="24" width="22" height="18" rx="3" className="hl-box" />
            <text x="25" y="37" textAnchor="middle" className="hl-box-text">H</text>
            <path d="M30 56 L44 40 H78 L92 56" className="hl-frame" />
            <path d="M36 42 H72 Q80 42 84 34 L88 26" className="hl-body" />
            <path d="M86 26 h8" className="hl-bar" />
            <path d="M58 40 L60 26 L74 30 L86 27" className="hl-rider-arm" />
            <path d="M58 40 L66 50 L74 50" className="hl-rider-leg" />
            <circle cx="61" cy="17" r="8" className="hl-helmet" />
            <path d="M63 14 h6" className="hl-visor" />
          </g>
          <Wheel x={30} />
          <Wheel x={92} />
        </svg>
        <div className="hl-road">
          <span />
        </div>
      </div>
      {!compact && (
        <div className="hl-word" aria-hidden="true">
          {"HOKADA".split("").map((letter, index) => (
            <span key={index} style={{ animationDelay: `${index * 0.09}s` }}>
              {letter}
            </span>
          ))}
        </div>
      )}
      <p className="hl-message">{message || TIPS[tip]}</p>
      {message && full && <p className="hl-tip">{TIPS[tip]}</p>}
    </div>
  );
}
