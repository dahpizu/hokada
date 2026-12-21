import { useEffect, useState } from "react";
import {
  Bike,
  Copy,
  Download,
  KeyRound,
  MapPin,
  MoreVertical,
  PawPrint,
  Package,
  Share,
  ShieldCheck,
  ShoppingBasket,
  Smartphone,
  SquarePlus,
  Wallet,
  X,
} from "lucide-react";
import { isIos } from "../lib/push";
import { supportWhatsAppLink } from "../../shared/support";
import { WhatsAppIcon } from "./WhatsAppButton";

// hokada.ng: the download website. Each app has an Android button (opens the
// app with the phone's own Install box) and an iPhone button (Share → Add to
// Home Screen steps). Laptops get a QR code to scan with the phone. Inside
// Instagram/TikTok/Facebook, apps can't be installed, so we say how to open
// the page in the phone's real browser first.
const base = import.meta.env.BASE_URL.replace(/\/+$/, "");

const APPS = {
  customer: {
    name: "HOKADA",
    icon: "hokada-icon-192.png",
    path: "/app/",
    pitch: "Send parcels, get shopping and pets delivered across Lagos.",
  },
  rider: {
    name: "HOKADA Rider",
    icon: "hokada-rider-icon-192.png",
    path: "/rider/",
    pitch: "Deliver, shop for customers, carry pets. Withdraw any time.",
  },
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

function appUrl(app, extra = "") {
  const from = new URLSearchParams(window.location.search).get("from");
  return `${base}${APPS[app].path}?get=1${from ? `&from=${encodeURIComponent(from)}` : ""}${extra}`;
}

function IosSteps({ name }) {
  return (
    <ol className="site-steps">
      <li>
        Open this page in <b>Safari</b> on your iPhone and tap <b>Get it on iPhone</b>.
      </li>
      <li>
        Tap{" "}
        <b className="ios-share-chip">
          <Share size={15} aria-hidden="true" /> Share
        </b>{" "}
        at the bottom of Safari (on newer iPhones, tap <b>⋯</b> first, then <b>Share</b>).
      </li>
      <li>
        Scroll down, tap{" "}
        <b className="ios-share-chip">
          <SquarePlus size={15} aria-hidden="true" /> Add to Home Screen
        </b>
        , then <b>Add</b>. {name} is now on your Home Screen.
      </li>
    </ol>
  );
}

function AndroidSteps({ name }) {
  return (
    <ol className="site-steps">
      <li>
        Open this page in <b>Chrome</b> on your Android phone.
      </li>
      <li>
        Tap <b>Download for Android</b>, then <b>Install</b>.
      </li>
      <li>
        {name} appears with your other apps. If no Install box shows, tap the menu{" "}
        <b className="ios-share-chip">
          <MoreVertical size={15} aria-hidden="true" />
        </b>{" "}
        and choose <b>Install app</b>.
      </li>
    </ol>
  );
}

// Laptop: QR code to open the right app page on the phone.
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
  return src ? <img className="site-qr" src={src} alt="QR code to open HOKADA on your phone" width="180" height="180" /> : null;
}

function HowToSheet({ app, os, device, onClose }) {
  const { name } = APPS[app];
  const fullUrl = `${window.location.origin}${appUrl(app)}`;
  return (
    <div className="getapp-backdrop" role="dialog" aria-modal="true" aria-labelledby="site-howto-title" onClick={onClose}>
      <section className="getapp-sheet" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="getapp-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <img className="getapp-icon" src={`${base}/${APPS[app].icon}`} alt="" width="72" height="72" />
        <h2 id="site-howto-title">
          {name} on {os === "ios" ? "iPhone" : "Android"}
        </h2>
        {device === "desktop" && (
          <>
            <p>Scan this with your phone's camera:</p>
            <QrCode url={fullUrl} />
            <p className="getapp-small">Or follow these steps on your phone:</p>
          </>
        )}
        {os === "ios" ? <IosSteps name={name} /> : <AndroidSteps name={name} />}
        <button type="button" className="getapp-later" onClick={onClose}>
          Close
        </button>
      </section>
    </div>
  );
}

function InAppNotice({ device }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  const ios = device === "inapp-ios";
  return (
    <div className="site-inapp" role="alert">
      <strong>Open this page in {ios ? "Safari" : "Chrome"} to download</strong>
      <span>
        Apps can't be installed from inside Instagram, TikTok or Facebook. Tap the <b>⋯</b> menu (top or bottom corner) and
        choose <b>{ios ? "Open in external browser" : "Open in Chrome"}</b>, or copy the link and paste it in {ios ? "Safari" : "Chrome"}.
      </span>
      <button type="button" onClick={copy}>
        <Copy size={15} /> {copied ? "Link copied ✓" : "Copy link"}
      </button>
    </div>
  );
}

function AppCard({ app, device, onHowTo }) {
  const { name, icon, pitch } = APPS[app];
  const phoneOs = device === "ios" || device === "inapp-ios" ? "ios" : device === "android" || device === "inapp-android" ? "android" : null;
  const inApp = device.startsWith("inapp");

  // Go straight to the app (with the install guide) on the matching phone;
  // otherwise explain how, with a QR code on laptops.
  function button(os) {
    const mine = phoneOs === os;
    const label = os === "ios" ? "Get it on iPhone" : "Download for Android";
    const Icon = os === "ios" ? Smartphone : Download;
    const className = `site-download${mine ? " is-mine" : ""}`;
    if (mine && !inApp) {
      return (
        <a className={className} href={appUrl(app)}>
          <Icon size={18} aria-hidden="true" />
          <span>
            {label}
            <small>Your phone</small>
          </span>
        </a>
      );
    }
    return (
      <button type="button" className={className} onClick={() => onHowTo(app, os)}>
        <Icon size={18} aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <article className={`site-app site-app-${app}`}>
      <div className="site-app-head">
        <img src={`${base}/${icon}`} alt="" width="56" height="56" />
        <div>
          <h2>{name}</h2>
          <p>{pitch}</p>
        </div>
      </div>
      <div className="site-app-buttons">
        {phoneOs === "ios" ? (
          <>
            {button("ios")}
            {button("android")}
          </>
        ) : (
          <>
            {button("android")}
            {button("ios")}
          </>
        )}
      </div>
    </article>
  );
}

export default function Landing() {
  const [device] = useState(deviceKind);
  const [howTo, setHowTo] = useState(null);

  return (
    <main className="site">
      {device.startsWith("inapp") && <InAppNotice device={device} />}

      <section className="site-hero">
        <img className="site-logo" src={`${base}/hokada-icon.svg`} alt="" width="80" height="80" />
        <h1>
          Buy <span>anything.</span>
          <br />
          We'll bring it.
        </h1>
        <p className="site-lead">Parcels, supermarket shopping and even pets, delivered across Lagos by trusted riders.</p>
        <p className="site-free">Free · Android and iPhone · No app store needed</p>
      </section>

      <section className="site-apps" aria-label="Download the apps">
        <AppCard app="customer" device={device} onHowTo={(app, os) => setHowTo({ app, os })} />
        <AppCard app="rider" device={device} onHowTo={(app, os) => setHowTo({ app, os })} />
      </section>

      <section className="site-section">
        <h2>How it works</h2>
        <ol className="site-how">
          <li>
            <b>Tell us what you need</b>
            <span>A parcel to send, or a shopping list for the supermarket.</span>
          </li>
          <li>
            <b>A nearby rider takes it</b>
            <span>Pay in the app. Follow your rider live on the map.</span>
          </li>
          <li>
            <b>Get it at your door</b>
            <span>Give the rider your delivery code only when it's in your hands.</span>
          </li>
        </ol>
      </section>

      <section className="site-section">
        <h2>What we deliver</h2>
        <div className="site-grid">
          <div>
            <ShoppingBasket size={22} aria-hidden="true" />
            <b>We shop for you</b>
            <span>Rice, frozen chicken, foodstuff, drinks, toiletries. Send the list, we buy and bring it.</span>
          </div>
          <div>
            <Package size={22} aria-hidden="true" />
            <b>Send dispatch</b>
            <span>Documents, parcels and orders to your customers, picked up fast.</span>
          </div>
          <div>
            <PawPrint size={22} aria-hidden="true" />
            <b>Pets too</b>
            <span>Safe trips for your cat or dog with a careful rider.</span>
          </div>
        </div>
      </section>

      <section className="site-section">
        <h2>Why HOKADA is safe</h2>
        <div className="site-grid">
          <div>
            <KeyRound size={22} aria-hidden="true" />
            <b>Delivery code</b>
            <span>The rider can't finish the delivery without the receiver's code.</span>
          </div>
          <div>
            <MapPin size={22} aria-hidden="true" />
            <b>Live tracking</b>
            <span>See where your rider is, and share a tracking link with the receiver.</span>
          </div>
          <div>
            <ShieldCheck size={22} aria-hidden="true" />
            <b>Checked riders</b>
            <span>Every rider is checked by HOKADA before they get jobs.</span>
          </div>
          <div>
            <Wallet size={22} aria-hidden="true" />
            <b>Paid in the app</b>
            <span>Never give the rider cash for delivery. It's already paid.</span>
          </div>
        </div>
      </section>

      <section className="site-section site-riders">
        <Bike size={28} aria-hidden="true" />
        <h2>Ride with HOKADA</h2>
        <p>Got a bicycle, scooter, ladies' bike or motorcycle? Earn from deliveries, shopping errands and pet trips, and withdraw your earnings to your bank any time.</p>
        <a className="site-rider-link" href={phoneOrDesktopRiderHref(device)} onClick={(event) => riderClick(event, device, setHowTo)}>
          Join as a rider
        </a>
      </section>

      <section className="site-section">
        <h2>Questions</h2>
        <details>
          <summary>Is it really an app?</summary>
          <p>
            Yes. On Android it installs like any other app, with its own icon. On iPhone you add it to your Home Screen from
            Safari, and it opens full screen like an app. No app store or download size to worry about.
          </p>
        </details>
        <details>
          <summary>Is it free?</summary>
          <p>The apps are free. You only pay for each delivery, and you see the price before you order.</p>
        </details>
        <details>
          <summary>Where do you deliver?</summary>
          <p>Across Lagos. The app tells you straight away if an address is outside our area.</p>
        </details>
        <details>
          <summary>How do I pay?</summary>
          <p>In the app, by card or bank transfer through Paystack. The rider never collects money for delivery.</p>
        </details>
      </section>

      <section className="site-section site-contact">
        <h2>Need help?</h2>
        <a className="site-whatsapp" href={supportWhatsAppLink("Hello HOKADA, I have a question.")} target="_blank" rel="noopener noreferrer">
          <WhatsAppIcon size={20} /> Chat with us on WhatsApp
        </a>
        <nav className="site-links">
          <a href={`${base}/terms.html`}>Terms</a>
          <a href={`${base}/privacy.html`}>Privacy</a>
        </nav>
      </section>

      {howTo && <HowToSheet app={howTo.app} os={howTo.os} device={device} onClose={() => setHowTo(null)} />}
    </main>
  );
}

function phoneOrDesktopRiderHref(device) {
  return device === "android" || device === "ios" ? appUrl("rider") : "#";
}

function riderClick(event, device, setHowTo) {
  if (device === "android" || device === "ios") return;
  event.preventDefault();
  setHowTo({ app: "rider", os: device === "inapp-ios" ? "ios" : "android" });
}
