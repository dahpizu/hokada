import { useEffect, useState } from "react";
import { Download, MoreHorizontal, MoreVertical, Share, SquarePlus, X } from "lucide-react";
import { canInstall, onInstallAvailable, promptInstall } from "../lib/install";
import { isInstalled, isIos } from "../lib/push";

// Opened from the front page's Download buttons (?get=1). Android: the
// phone's own Install box. iPhone: the Share → Add to Home Screen steps.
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

  useEffect(() => onInstallAvailable(setAvailable), []);
  useEffect(() => {
    if (!REMIND) return undefined;
    const timer = window.setTimeout(() => setOpen(true), REMIND_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!open || ios) return undefined;
    const timer = window.setTimeout(() => setWaited(true), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, ios]);

  if (!open) return null;

  async function install() {
    setBusy(true);
    try {
      if (await promptInstall()) setOpen(false);
    } finally {
      setBusy(false);
    }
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
        {REMIND && (
          <p className="getapp-why">
            You're using {name} in your browser. Add it to your phone so you get notifications{app === "rider" ? " for new jobs" : " about your orders"}.
          </p>
        )}
        {IN_APP && (
          <p className="getapp-inapp">
            Opened from WhatsApp, Instagram or another app? Tap its menu and choose <b>Open in {ios ? "Safari" : "Chrome"}</b> first.
          </p>
        )}

        {ios ? (
          <>
            <p>Add {name} to your Home Screen:</p>
            <ol className="getapp-steps">
              <li>
                Tap{" "}
                <b className="ios-share-chip">
                  <Share size={15} aria-hidden="true" /> Share
                </b>{" "}
                at the bottom of Safari. On newer iPhones, tap{" "}
                <b className="ios-share-chip">
                  <MoreHorizontal size={15} aria-hidden="true" />
                </b>{" "}
                first, then <b>Share</b>.
              </li>
              <li>
                Scroll down and tap{" "}
                <b className="ios-share-chip">
                  <SquarePlus size={15} aria-hidden="true" /> Add to Home Screen
                </b>
                , then <b>Add</b>.
              </li>
              <li>Open {name} from your Home Screen and sign in.</li>
            </ol>
          </>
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
                Tap <b>Install app</b> or <b>Add to Home screen</b>.
              </li>
            </ol>
          </>
        ) : (
          <p className="getapp-small">Getting the Install box ready…</p>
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
