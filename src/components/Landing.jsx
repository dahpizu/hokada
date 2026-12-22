import { useEffect, useRef, useState } from "react";
import {
  Bike,
  CheckCircle2,
  Copy,
  KeyRound,
  MapPin,
  MoreHorizontal,
  MoreVertical,
  Package,
  PawPrint,
  Share,
  ShieldCheck,
  ShoppingBasket,
  SquarePlus,
  Wallet,
  X,
} from "lucide-react";
import { isIos } from "../lib/push";
import { canInstall, onInstallAvailable, promptInstall } from "../lib/install";
import { supportWhatsAppLink } from "../../shared/support";
import { WhatsAppIcon } from "./WhatsAppButton";

// hokada.ng: HOKADA's website. Customers first (download HOKADA), riders in
// their own section further down. On Android the Download button opens the
// phone's own "Install HOKADA" box right here (this page carries the
// customer app's manifest, see boot.js). On iPhone it shows the Share → Add
// to Home Screen steps. Laptops get a QR code.
const base = import.meta.env.BASE_URL.replace(/\/+$/, "");

const APPS = {
  customer: { name: "HOKADA", icon: "hokada-icon-192.png", path: "/app/" },
  rider: { name: "HOKADA Rider", icon: "hokada-rider-icon-192.png", path: "/rider/" },
};

function deviceKind() {
  const ua = navigator.userAgent || "";
  if (/Instagram|FBAN|FBAV|FB_IAB|FBIOS|TikTok|musical_ly|Bytedance|Snapchat|Twitter|LinkedInApp|Line\//i.test(ua)) {
    return isIos() ? "inapp-ios" : "inapp-android";
  }
  if (isIos()) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function appUrl(app) {
  const from = new URLSearchParams(window.location.search).get("from");
  return `${base}${APPS[app].path}?get=1${from ? `&from=${encodeURIComponent(from)}` : ""}`;
}

/* ---------- Brand icons ---------- */
function AndroidIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85a.637.637 0 0 0-.83.22l-1.88 3.24a11.43 11.43 0 0 0-8.94 0L5.65 5.67a.643.643 0 0 0-.87-.2c-.28.18-.37.54-.22.83L6.4 9.48A10.78 10.78 0 0 0 1 18h22a10.78 10.78 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

function AppleIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 1.43c0 1.14-.42 2.2-1.13 3-.84.94-2.02 1.6-3.12 1.5-.15-1.1.43-2.27 1.13-3.03.79-.87 2.14-1.52 3.12-1.47zM20.5 17.2c-.56 1.27-.83 1.84-1.55 2.96-1 1.56-2.42 3.5-4.17 3.51-1.56.02-1.960-1.01-4.07-1-2.11.01-2.55 1.02-4.11 1-1.75-.02-3.09-1.77-4.1-3.33C-.31 16.03-.6 10.97 1.16 8.28c1.25-1.92 3.23-3.04 5.08-3.04 1.89 0 3.08 1.03 4.64 1.03 1.52 0 2.44-1.04 4.62-1.04 1.65 0 3.4.9 4.64 2.45-4.08 2.24-3.42 8.07.36 9.52z" />
    </svg>
  );
}

/* ---------- Install steps ---------- */
function IosSteps({ name, here }) {
  return (
    <ol className="hk-steps">
      {!here && (
        <li>
          Open this page in <b>Safari</b> on your iPhone.
        </li>
      )}
      <li>
        Tap{" "}
        <b className="ios-share-chip">
          <Share size={15} aria-hidden="true" /> Share
        </b>{" "}
        at the bottom of Safari. On newer iPhones tap{" "}
        <b className="ios-share-chip">
          <MoreHorizontal size={15} aria-hidden="true" />
        </b>{" "}
        first, then <b>Share</b>.
      </li>
      <li>
        Scroll down, tap{" "}
        <b className="ios-share-chip">
          <SquarePlus size={15} aria-hidden="true" /> Add to Home Screen
        </b>
        , then <b>Add</b>.
      </li>
      <li>Open {name} from your Home Screen. Done!</li>
    </ol>
  );
}

function AndroidSteps({ name }) {
  return (
    <ol className="hk-steps">
      <li>
        Open this page in <b>Chrome</b> on your Android phone.
      </li>
      <li>
        Tap <b>Download for Android</b>, then <b>Install</b>.
      </li>
      <li>
        {name} lands with your other apps. No Install box? Tap{" "}
        <b className="ios-share-chip">
          <MoreVertical size={15} aria-hidden="true" />
        </b>{" "}
        then <b>Install app</b>.
      </li>
    </ol>
  );
}

function QrCode({ url }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((qr) => qr.toDataURL(url, { margin: 1, width: 360, color: { dark: "#14213d", light: "#ffffff" } }))
      .then((data) => active && setSrc(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url]);
  return src ? <img className="hk-qr" src={src} alt="QR code to get HOKADA on your phone" width="180" height="180" /> : null;
}

function HowToSheet({ app, os, device, onClose }) {
  const { name, icon } = APPS[app];
  const here = device === "ios" && os === "ios" && app === "customer";
  return (
    <div className="getapp-backdrop" role="dialog" aria-modal="true" aria-labelledby="hk-howto-title" onClick={onClose}>
      <section className="getapp-sheet" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="getapp-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <img className="getapp-icon" src={`${base}/${icon}`} alt="" width="72" height="72" />
        <h2 id="hk-howto-title">
          Get {name} on {os === "ios" ? "iPhone" : "Android"}
        </h2>
        {device === "desktop" && (
          <>
            <p>Point your phone's camera at this code:</p>
            <QrCode url={`${window.location.origin}${appUrl(app)}`} />
            <p className="getapp-small">Or on your phone:</p>
          </>
        )}
        {os === "ios" ? <IosSteps name={name} here={here} /> : <AndroidSteps name={name} />}
        {here && (
          <p className="hk-arrow-hint" aria-hidden="true">
            Share is down here ↓
          </p>
        )}
        <button type="button" className="getapp-later" onClick={onClose}>
          Close
        </button>
      </section>
    </div>
  );
}

function InAppNotice({ device }) {
  const [copied, setCopied] = useState(false);
  const ios = device === "inapp-ios";
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="hk-inapp" role="alert">
      <strong>Open this page in {ios ? "Safari" : "Chrome"} to download</strong>
      <span>
        Apps can't be installed inside Instagram, TikTok or Facebook. Tap <b>⋯</b> and choose{" "}
        <b>{ios ? "Open in external browser" : "Open in Chrome"}</b>, or copy the link into {ios ? "Safari" : "Chrome"}.
      </span>
      <button type="button" onClick={copy}>
        <Copy size={15} /> {copied ? "Link copied ✓" : "Copy link"}
      </button>
    </div>
  );
}

/* ---------- Download buttons ---------- */
function DownloadButtons({ app, device, onHowTo, onInstalled, light }) {
  const [installReady, setInstallReady] = useState(() => canInstall());
  useEffect(() => onInstallAvailable(setInstallReady), []);
  const phone = device === "ios" ? "ios" : device === "android" ? "android" : null;

  async function android() {
    if (device !== "android") {
      onHowTo(app, "android");
      return;
    }
    // HOKADA: the phone's own Install box, right here.
    if (app === "customer" && installReady) {
      if (await promptInstall()) onInstalled();
      return;
    }
    window.location.href = appUrl(app);
  }

  function iphone() {
    if (device === "ios" && app === "rider") {
      window.location.href = appUrl("rider");
      return;
    }
    onHowTo(app, "ios");
  }

  const order = phone === "ios" ? ["ios", "android"] : ["android", "ios"];
  return (
    <div className={`hk-buttons${light ? " is-light" : ""}`}>
      {order.map((os) =>
        os === "android" ? (
          <button key="android" type="button" className={`hk-store${phone === "android" ? " is-mine" : ""}`} onClick={android}>
            <AndroidIcon size={26} />
            <span>
              <small>Download for</small>
              <b>Android</b>
            </span>
          </button>
        ) : (
          <button key="ios" type="button" className={`hk-store${phone === "ios" ? " is-mine" : ""}`} onClick={iphone}>
            <AppleIcon size={24} />
            <span>
              <small>Get it on</small>
              <b>iPhone</b>
            </span>
          </button>
        )
      )}
    </div>
  );
}

/* ---------- Scenery ---------- */
function RiderArt() {
  return (
    <svg viewBox="0 0 512 512" aria-hidden="true">
      <g stroke="#fff" strokeWidth="16" strokeLinecap="round" opacity=".85" className="hk-speed">
        <line x1="40" y1="250" x2="92" y2="250" />
        <line x1="26" y1="292" x2="86" y2="292" />
      </g>
      <rect x="102" y="170" width="130" height="118" rx="18" fill="#1d3564" />
      <g fill="#f97316">
        <rect x="138" y="196" width="18" height="66" rx="4" />
        <rect x="178" y="196" width="18" height="66" rx="4" />
        <rect x="150" y="220" width="34" height="16" rx="3" />
      </g>
      <path d="M120 330 Q130 290 200 292 L300 292 Q330 292 350 260 L372 196 L398 196 L376 270 Q360 330 410 338 L410 352 L120 352 Z" fill="#1d3564" />
      <rect x="362" y="176" width="58" height="22" rx="11" fill="#1d3564" />
      <path d="M230 292 L250 196 Q256 170 284 172 L318 176 Q336 180 332 200 L318 262 L280 262 L270 292 Z" fill="#fff" />
      <path d="M300 196 L364 196" stroke="#fff" strokeWidth="22" strokeLinecap="round" />
      <circle cx="292" cy="132" r="40" fill="#fff" />
      <path d="M252 132 A40 40 0 0 1 332 132 Z" fill="#f97316" />
      <circle cx="160" cy="370" r="44" fill="#fff" />
      <circle cx="160" cy="370" r="20" fill="#1d3564" />
      <circle cx="382" cy="370" r="44" fill="#fff" />
      <circle cx="382" cy="370" r="20" fill="#1d3564" />
    </svg>
  );
}

// Lagos landmarks, left to right: Third Mainland Bridge, National Theatre,
// the Three Wise Men statue, Lekki–Ikoyi Link Bridge and Marina buildings.
const MARINA = [[1214, 48, 150], [1268, 40, 205], [1314, 66, 125], [1386, 54, 175]];
const WISE_MEN = [[676, 0], [715, -8], [754, 0]];
const LINK_CABLES = [892, 924, 956, 988, 1072, 1104, 1136, 1168];

function Skyline() {
  return (
    <svg className="hk-skyline" viewBox="0 0 1440 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {/* Third Mainland Bridge: long, low, on many piers */}
      <rect x="0" y="204" width="300" height="10" rx="2" />
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={12 + i * 30} y="214" width="7" height="46" />
      ))}

      {/* National Theatre: the "military cap" roof */}
      <rect x="338" y="228" width="196" height="32" />
      <path d="M318 236 Q318 226 330 226 L542 226 Q554 226 554 236 Z" />
      <path d="M336 226 Q350 150 436 146 Q522 150 536 226 Z" />
      {[372, 404, 436, 468, 500].map((x) => (
        <path key={x} className="hk-rib" d={`M${x} 224 Q${436 + (x - 436) * 0.55} 168 436 150`} />
      ))}

      {/* Three Wise Men statue on its plinth */}
      <rect x="640" y="228" width="150" height="32" rx="3" />
      <rect x="656" y="214" width="118" height="16" rx="2" />
      {WISE_MEN.map(([cx, lift]) => (
        <g key={cx}>
          <path d={`M${cx - 20} 214 L${cx - 13} ${152 + lift} Q${cx} ${142 + lift} ${cx + 13} ${152 + lift} L${cx + 20} 214 Z`} />
          <circle cx={cx} cy={134 + lift} r="9" />
          <path d={`M${cx - 9} ${128 + lift} L${cx - 6} ${117 + lift} L${cx + 11} ${121 + lift} L${cx + 9} ${128 + lift} Z`} />
        </g>
      ))}

      {/* Lekki–Ikoyi Link Bridge: one tall pylon with fanned cables */}
      <path d="M862 214 Q1030 204 1198 214 L1198 222 Q1030 212 862 222 Z" />
      {[900, 980, 1080, 1160].map((x) => (
        <rect key={x} x={x} y="220" width="6" height="40" />
      ))}
      <path d="M1022 260 L1038 260 L1041 58 L1031 54 Z" />
      {LINK_CABLES.map((x, i) => (
        <line key={x} x1="1035" y1={70 + (i % 4) * 14} x2={x} y2="212" stroke="#fff" strokeWidth="1.6" />
      ))}

      {/* Marina buildings */}
      {MARINA.map(([x, w, h]) => (
        <g key={x}>
          <rect x={x} y={260 - h} width={w} height={h} rx="4" />
          {Array.from({ length: Math.floor((h - 30) / 34) }, (_, row) => (
            <rect key={row} className="hk-window" x={x + 10} y={260 - h + 18 + row * 34} width={w - 20} height="10" rx="2" />
          ))}
        </g>
      ))}
    </svg>
  );
}

function PhoneMock() {
  return (
    <div className="hk-phone" aria-hidden="true">
      <div className="hk-phone-screen">
        <div className="hk-phone-top">
          <img src={`${base}/hokada-icon-192.png`} alt="" width="26" height="26" />
          <b>HOKADA</b>
          <span className="hk-live">● Live</span>
        </div>
        <div className="hk-map">
          <svg viewBox="0 0 260 170" preserveAspectRatio="none">
            <path d="M20 -10 L 70 190" className="hk-road-thin" />
            <path d="M180 -10 L 210 190" className="hk-road-thin" />
            <path d="M-10 80 L 280 95" className="hk-road-thin" />
            <path d="M-10 130 C 60 120, 80 40, 150 50 S 240 110, 280 30" className="hk-road-line" />
          </svg>
          <span className="hk-pin hk-pin-shop">🛒</span>
          <span className="hk-pin hk-pin-home">🏠</span>
          <span className="hk-dot" />
        </div>
        <div className="hk-order">
          <div className="hk-order-head">
            <b>Your shopping</b>
            <span className="hk-eta">On the way</span>
          </div>
          <ul>
            <li style={{ "--i": 0 }}>
              <span>🥫</span> Tin tomatoes ×3 <CheckCircle2 size={16} />
            </li>
            <li style={{ "--i": 1 }}>
              <span>🪥</span> Toothpaste <CheckCircle2 size={16} />
            </li>
            <li style={{ "--i": 2 }}>
              <span>🧼</span> Detergent, 1kg <CheckCircle2 size={16} />
            </li>
          </ul>
          <div className="hk-code">
            Delivery code <b>4 8 2 7</b>
          </div>
        </div>
        <div className="hk-delivered">✅ Delivered!</div>
      </div>
    </div>
  );
}

const MARQUEE = ["🥫 Tin tomatoes", "🪥 Toothpaste", "📦 Parcels", "🧼 Detergent", "🧻 Tissue paper", "📄 Documents", "🐶 Pets", "🧴 Body cream", "🛍️ Online orders", "🛒 Supermarket lists"];

/* ---------- Page ---------- */
export default function Landing() {
  const [device] = useState(deviceKind);
  const [howTo, setHowTo] = useState(null);
  const [installed, setInstalled] = useState(false);
  const heroRef = useRef(null);

  // The page-wide overflow setting stops the top bar from sticking; on the
  // website, clip instead (same look, and the bar stays at the top).
  useEffect(() => {
    document.body.classList.add("hk-body");
    return () => document.body.classList.remove("hk-body");
  }, []);

  // Opened as hokada.ng/#riders (reload, shared link): go to that section
  // once the page has drawn, since the browser looked before it existed.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const timer = setTimeout(() => document.getElementById(id)?.scrollIntoView(), 150);
    return () => clearTimeout(timer);
  }, []);

  // Sections slide in as you scroll.
  useEffect(() => {
    const items = document.querySelectorAll("[data-reveal]");
    if (!("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("is-in"));
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            observer.unobserve(entry.target);
          }
        }),
      { threshold: 0.12 }
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  // Laptop: the phone and blobs follow the mouse a little.
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || !window.matchMedia?.("(pointer: fine)").matches) return undefined;
    function move(event) {
      const box = hero.getBoundingClientRect();
      hero.style.setProperty("--mx", ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
      hero.style.setProperty("--my", ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
    }
    hero.addEventListener("mousemove", move);
    return () => hero.removeEventListener("mousemove", move);
  }, []);

  const openHowTo = (app, os) => setHowTo({ app, os });
  const buttons = (app, light) => (
    <DownloadButtons app={app} device={device} onHowTo={openHowTo} onInstalled={() => setInstalled(true)} light={light} />
  );

  return (
    <div className="hk">
      {device.startsWith("inapp") && <InAppNotice device={device} />}

      <header className="hk-nav">
        <a className="hk-brand" href="#top">
          <img src={`${base}/hokada-icon.svg`} alt="" width="34" height="34" />
          HOKADA
        </a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#safe">Safety</a>
          <a href="#riders">Riders</a>
          <a href="#faq">Questions</a>
        </nav>
        <a className="hk-nav-cta" href="#riders">
          <Bike size={17} aria-hidden="true" /> Become a rider
        </a>
      </header>

      <section className="hk-hero" id="top" ref={heroRef}>
        <span className="hk-blob hk-blob-a" />
        <span className="hk-blob hk-blob-b" />
        <span className="hk-blob hk-blob-c" />
        <div className="hk-hero-inner">
          <div className="hk-hero-text">
            <span className="hk-pill">🛵 Now delivering across Lagos</span>
            <h1>
              Buy <em>anything.</em>
              <br />
              We'll bring it.
            </h1>
            <p className="hk-lead">
              Send us your shopping list or a parcel. A trusted HOKADA rider buys it, picks it up and brings it to your
              door, fast.
            </p>
            <div id="download">{buttons("customer")}</div>
            {installed && <p className="hk-installed">🎉 HOKADA is installing. Find it with your other apps.</p>}
            <ul className="hk-trust">
              <li>✓ Free app</li>
              <li>✓ Live tracking</li>
              <li>✓ Delivery code</li>
            </ul>
          </div>
          <div className="hk-hero-art">
            <PhoneMock />
            <span className="hk-chip hk-chip-a">🛵 Rider 3 min away</span>
            <span className="hk-chip hk-chip-b">🥫 Tin tomatoes added</span>
            <span className="hk-chip hk-chip-c">🔑 Code 4827</span>
          </div>
        </div>
        <Skyline />
        <div className="hk-road">
          <div className="hk-rider">
            <RiderArt />
          </div>
        </div>
      </section>

      <div className="hk-marquee" aria-label="Things HOKADA delivers">
        <div className="hk-marquee-track">
          {[...MARQUEE, ...MARQUEE].map((item, index) => (
            <span key={index}>{item}</span>
          ))}
        </div>
      </div>

      <section className="hk-section" id="how">
        <p className="hk-eyebrow" data-reveal>
          How it works
        </p>
        <h2 data-reveal>Three taps. We do the running around.</h2>
        <ol className="hk-how">
          {[
            ["📝", "Tell us what you need", "A shopping list for the supermarket, or a parcel to pick up."],
            ["🛵", "A nearby rider takes it", "Pay safely in the app, then follow your rider live on the map."],
            ["🔑", "Get it at your door", "Give your delivery code only when it's in your hands."],
          ].map(([emoji, title, text], index) => (
            <li key={title} data-reveal style={{ "--d": `${index * 120}ms` }}>
              <span className="hk-how-num">{emoji}</span>
              <b>{title}</b>
              <span>{text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="hk-section" id="deliver">
        <p className="hk-eyebrow" data-reveal>
          What we deliver
        </p>
        <h2 data-reveal>If it fits on a bike, it's coming to you.</h2>
        <div className="hk-cards">
          <article className="hk-card hk-card-orange" data-reveal>
            <ShoppingBasket size={30} />
            <h3>We shop for you</h3>
            <p>Tin tomatoes, toothpaste, detergent, tissue paper, body cream. Send your supermarket list, your rider buys it and brings it.</p>
          </article>
          <article className="hk-card hk-card-navy" data-reveal style={{ "--d": "120ms" }}>
            <Package size={30} />
            <h3>Send dispatch</h3>
            <p>Documents, parcels and your customers' orders, picked up fast and delivered with a code.</p>
          </article>
          <article className="hk-card hk-card-cream" data-reveal style={{ "--d": "240ms" }}>
            <PawPrint size={30} />
            <h3>Pets too</h3>
            <p>Safe trips for your cat or dog with a careful rider.</p>
          </article>
        </div>
      </section>

      <section className="hk-safe" id="safe">
        <div className="hk-section">
          <p className="hk-eyebrow" data-reveal>
            Why HOKADA is safe
          </p>
          <h2 data-reveal>Your money and your items, protected.</h2>
          <div className="hk-safe-grid">
            {[
              [<KeyRound key="i" size={26} />, "Delivery code", "The rider can't finish without the receiver's code."],
              [<MapPin key="i" size={26} />, "Live tracking", "Watch your rider, and share a tracking link with the receiver."],
              [<ShieldCheck key="i" size={26} />, "Checked riders", "Every rider is checked by HOKADA before they get jobs."],
              [<Wallet key="i" size={26} />, "Paid in the app", "Never give the rider cash for delivery. It's already paid."],
            ].map(([icon, title, text], index) => (
              <div key={title} className="hk-safe-item" data-reveal style={{ "--d": `${index * 100}ms` }}>
                {icon}
                <b>{title}</b>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hk-riders" id="riders">
        <div className="hk-riders-inner">
          <div className="hk-riders-text" data-reveal>
            <p className="hk-eyebrow">For riders</p>
            <h2>Ride with HOKADA. Earn your way.</h2>
            <p>Got a bicycle, scooter, ladies' bike or motorcycle? Join HOKADA Rider and earn in Lagos.</p>
            <ul>
              <li>📦 Deliveries</li>
              <li>🛒 Shopping errands</li>
              <li>🐾 Pet trips</li>
              <li>💸 Withdraw your earnings any time</li>
            </ul>
          </div>
          <div className="hk-riders-card" data-reveal style={{ "--d": "150ms" }}>
            <div className="hk-riders-art">
              <RiderArt />
            </div>
            <b>HOKADA Rider</b>
            <span>Sign up in minutes. Get jobs near you.</span>
            {buttons("rider", true)}
          </div>
        </div>
      </section>

      <section className="hk-section" id="faq">
        <p className="hk-eyebrow" data-reveal>
          Questions
        </p>
        <h2 data-reveal>Good to know</h2>
        <div className="hk-faq">
          {[
            ["Is it a real app?", "Yes. On Android it installs like any other app. On iPhone you add it to your Home Screen from Safari and it opens full screen, like an app. No app store, nothing heavy to download."],
            ["Is it free?", "The app is free. You only pay for each delivery, and you see the price before you order."],
            ["Where do you deliver?", "Across Lagos. The app tells you straight away if an address is outside our area."],
            ["How do I pay?", "In the app, by card or bank transfer through Paystack. Riders never collect money for delivery."],
            ["Can I send things to someone else?", "Yes. Share a live tracking link and the delivery code with the receiver."],
          ].map(([question, answer]) => (
            <details key={question} data-reveal>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="hk-final">
        <div className="hk-final-inner" data-reveal>
          <img src={`${base}/hokada-icon.svg`} alt="" width="72" height="72" />
          <h2>Get HOKADA now</h2>
          <p>Free · Android and iPhone · Ready in seconds</p>
          {buttons("customer", true)}
        </div>
      </section>

      <footer className="hk-footer">
        <a className="hk-whatsapp" href={supportWhatsAppLink("Hello HOKADA, I have a question.")} target="_blank" rel="noopener noreferrer">
          <WhatsAppIcon size={20} /> Chat with us on WhatsApp
        </a>
        <nav>
          <a href="#riders">
            <Bike size={15} /> Become a rider
          </a>
          <a href={`${base}/terms.html`}>Terms</a>
          <a href={`${base}/privacy.html`}>Privacy</a>
          <a href={`${base}/image-credits.html`}>Photo credits</a>
        </nav>
      </footer>

      {howTo && <HowToSheet app={howTo.app} os={howTo.os} device={device} onClose={() => setHowTo(null)} />}
    </div>
  );
}
