import { useEffect, useState } from "react";
import { Download, MoreHorizontal, MoreVertical, Share, SquarePlus, X } from "lucide-react";
import { canInstall, onInstallAvailable, promptInstall } from "../lib/install";
import { isInstalled, isIos } from "../lib/push";
import { GET_APP_EVENT } from "../lib/getApp";

// Opened from the front page's Download buttons and the printed QR codes
// (?get=1). First the person picks iPhone or Android. Android: the phone's
// own Install box. iPhone: the Share → Add to Home Screen steps.
// The ?get=1 is removed straight away so the Home Screen icon opens the
// plain app address.
function wantsSheet() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("get") !== "1") return false;
  params.delete("get");
  const query = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  return !isInstalled();
}

const WANTED = typeof window !== "undefined" && wantsSheet();
const WAIT_MS = 4000;

// Also opens by itself for anyone using HOKADA in a phone's browser, once
// each time they come back, until they use the installed app. Never in the
// middle of a sign-in or payment link.
const SHOWN_KEY = "hokada-getapp-shown";
const REMIND_AFTER_MS = 2500;
function wantsReminder() {
  if (WANTED || isInstalled()) return false;
  if (!/iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "")) return false;
  if (/access_token|type=|code=|reference=|trxref=|error=/.test(`${window.location.search}${window.location.hash}`)) return false;
  try {
    if (sessionStorage.getItem(SHOWN_KEY)) return false;
    sessionStorage.setItem(SHOWN_KEY, "1");
  } catch {
    return false;
  }
  return true;
}
const REMIND = typeof window !== "undefined" && wantsReminder();
// Links opened inside these apps can't be added to the Home Screen.
const IN_APP = typeof navigator !== "undefined" && /FBAN|FBAV|Instagram|WhatsApp|TikTok|musical_ly|Snapchat|Twitter|LinkedInApp|; wv\)/i.test(navigator.userAgent || "");

export default function GetAppSheet({ app = "customer" }) {
  const [open, setOpen] = useState(WANTED);
  const [available, setAvailable] = useState(() => canInstall());
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = app === "rider" ? "HOKADA Rider" : "HOKADA";
  const ios = isIos();
  // An iPhone goes straight to the iPhone steps; others pick their phone.
  const firstPhone = ios ? "iphone" : null;
  const [phone, setPhone] = useState(firstPhone);

  // Set when another screen opens this (e.g. right after paying).
  const [reason, setReason] = useState("");

  useEffect(() => onInstallAvailable(setAvailable), []);
  useEffect(() => {
    const openFor = (event) => {
      setReason(event.detail?.reason || "");
      setPhone(firstPhone);
      setOpen(true);
    };
    window.addEventListener(GET_APP_EVENT, openFor);
    return () => window.removeEventListener(GET_APP_EVENT, openFor);
  }, [firstPhone]);
  useEffect(() => {
    if (!REMIND) return undefined;
    const timer = window.setTimeout(() => setOpen(true), REMIND_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!open || phone !== "android") return undefined;
    const timer = window.setTimeout(() => setWaited(true), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, phone]);

  if (!open) return null;

  async function install() {
    setBusy(true);
    try {
      if (await promptInstall()) setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  // The Android button itself opens the Install box when the phone is ready,
  // so it feels like a normal app download.
  function chooseAndroid() {
    setPhone("android");
    if (!ios && canInstall()) install();
  }

  return (
    <div className={`getapp-backdrop getapp-page getapp-page-${app}`} role="dialog" aria-modal="true" aria-labelledby="getapp-title">
      <section className="getapp-sheet">
        <button type="button" className="getapp-close" onClick={() => setOpen(false)} aria-label="Close">
          <X size={18} />
        </button>
        <img
          className="getapp-icon"
          src={`${import.meta.env.BASE_URL}${app === "rider" ? "hokada-rider-icon-192.png" : "hokada-icon-192.png"}`}
          alt=""
          width="72"
          height="72"
        />
        <h2 id="getapp-title">Get {name}</h2>
        <p className="getapp-free">Free · takes 10 seconds · no app store needed</p>
        {reason && <p className="getapp-why">{reason}</p>}
        {REMIND && !reason && (
          <p className="getapp-why">
            {app === "rider"
              ? `You're using ${name} in your browser. Add it to your phone so you get notifications for new jobs.`
              : `You're using ${name} in your browser. Get the app to know the moment a rider accepts your order and when they arrive.`}
          </p>
        )}
        {IN_APP && (
          <p className="getapp-inapp">
            Opened from WhatsApp, Instagram or another app? Tap its menu and choose <b>Open in {ios ? "Safari" : "Chrome"}</b> first.
          </p>
        )}

        {phone === null ? (
          <>
            <p>Which phone do you have?</p>
            <div className="getapp-choose">
              <button type="button" className="getapp-phone" onClick={() => setPhone("iphone")}>
                <span aria-hidden="true">📱</span>
                <b>Download for iPhone</b>
                {ios && <small>Your phone</small>}
              </button>
              <button type="button" className="getapp-phone" onClick={chooseAndroid} disabled={busy}>
                <span aria-hidden="true">🤖</span>
                <b>Download for Android</b>
                {!ios && /Android/i.test(navigator.userAgent || "") && <small>Your phone</small>}
              </button>
            </div>
          </>
        ) : phone === "iphone" ? (
          <>
            {!ios && <p className="getapp-inapp">This isn't an iPhone. Open this page on the iPhone you want to use.</p>}
            {app === "customer" && (
              <video
                className="getapp-video"
                src={`${import.meta.env.BASE_URL}how-to/add-to-home-screen-iphone.mp4`}
                poster={`${import.meta.env.BASE_URL}how-to/add-to-home-screen-iphone.jpg`}
                autoPlay
                muted
                loop
                playsInline
                preload="auto"
                aria-label="Video: how to add HOKADA to your iPhone Home Screen"
              />
            )}
            <p>Add {name} to your Home Screen in Safari:</p>
            <ol className="getapp-steps">
              <li>
                Tap{" "}
                <b className="ios-share-chip">
                  <MoreHorizontal size={15} aria-hidden="true" />
                </b>{" "}
                at the bottom of the screen. (Already see Share? Go to step 2.)
              </li>
              <li>
                Tap{" "}
                <b className="ios-share-chip">
                  <Share size={15} aria-hidden="true" /> Share
                </b>
                .
              </li>
              <li>
                Scroll down and tap{" "}
                <b className="ios-share-chip">
                  <SquarePlus size={15} aria-hidden="true" /> Add to Home Screen
                </b>
                .
              </li>
              <li>
                Leave <b>Open as Web App</b> on, then tap <b>Add</b> at the top.
              </li>
              <li>Open {name} from your Home Screen (not Safari) and sign in.</li>
              <li>
                Tap <b>Turn on</b> when it asks about notifications.
              </li>
            </ol>
            <div className="getapp-use">
              <b>Using {name} as an app</b>
              <span>
                {app === "rider"
                  ? "From now on, always open HOKADA Rider from its Home Screen icon. You'll get a notification for every new job, even with the app closed."
                  : "From now on, always open HOKADA from its Home Screen icon. It opens full screen like any app, keeps you signed in, and tells you when a rider accepts, arrives and delivers, even with the app closed."}
              </span>
            </div>
          </>
        ) : ios ? (
          <p className="getapp-inapp">This is an iPhone. Tap <b>Choose another phone</b> and pick <b>iPhone</b>.</p>
        ) : available ? (
          <>
            <p>Tap the button and then <b>Install</b>. {name} will be on your Home Screen.</p>
            <button type="button" className="getapp-install" onClick={install} disabled={busy}>
              <Download size={18} />
              {busy ? "Opening…" : `Install ${name}`}
            </button>
          </>
        ) : waited ? (
          <>
            <p>Your browser didn't show the Install box. You can add it yourself:</p>
            <ol className="getapp-steps">
              <li>
                Tap the menu{" "}
                <b className="ios-share-chip">
                  <MoreVertical size={15} aria-hidden="true" />
                </b>{" "}
                at the top right of Chrome.
              </li>
              <li>
                Tap <b>Install app</b> or <b>Add to home screen</b>.
              </li>
              <li>
                If it asks, choose <b>Install</b>, not <b>Create shortcut</b>. (A shortcut opens in Chrome and its
                notifications say Chrome.)
              </li>
            </ol>
          </>
        ) : (
          <p className="getapp-small">Getting the Install box ready…</p>
        )}
        {phone !== null && (
          <button type="button" className="getapp-later" onClick={() => setPhone(null)}>
            ← Choose another phone
          </button>
        )}

        <p className="getapp-already">
          <b>Already added it?</b> Close this browser and open {name} from your Home Screen. If it still opens here, close {name} fully and open it again.
        </p>
        <button type="button" className="getapp-later" onClick={() => setOpen(false)}>
          Not now
        </button>
      </section>
    </div>
  );
}
