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

export default function GetAppSheet({ app = "customer" }) {
  const [open, setOpen] = useState(WANTED);
  const [available, setAvailable] = useState(() => canInstall());
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = app === "rider" ? "HOKADA Rider" : "HOKADA";
  const ios = isIos();

  useEffect(() => onInstallAvailable(setAvailable), []);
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
            <p className="getapp-small">Already installed? Open {name} from your Home Screen.</p>
          </>
        ) : (
          <p className="getapp-small">Getting the Install box ready…</p>
        )}

        <button type="button" className="getapp-later" onClick={() => setOpen(false)}>
          Skip, use it in the browser
        </button>
      </section>
    </div>
  );
}
