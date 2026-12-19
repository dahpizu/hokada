import { useEffect, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";
import { canInstall, onInstallAvailable, promptInstall } from "../lib/install";
import { isInstalled } from "../lib/push";

// "Install HOKADA" card with a real Install button. Only appears where the
// browser offers one (Android Chrome and similar), and not once installed.
export default function InstallPrompt({ app = "customer" }) {
  const dismissKey = `hokada-install-dismissed-${app}`;
  const [available, setAvailable] = useState(() => canInstall());
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(dismissKey) === "1");
  const [busy, setBusy] = useState(false);

  useEffect(() => onInstallAvailable(setAvailable), []);

  if (!available || dismissed || isInstalled()) return null;

  function dismiss() {
    localStorage.setItem(dismissKey, "1");
    setDismissed(true);
  }

  async function install() {
    setBusy(true);
    try {
      await promptInstall();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="notify-card install-card" aria-live="polite">
      <button type="button" className="notify-close" onClick={dismiss} aria-label="Not now">
        <X size={16} />
      </button>
      <div className="notify-icon">
        <Smartphone size={20} />
      </div>
      <div className="notify-text">
        <strong>{app === "rider" ? "Add HOKADA Rider to your phone" : "Add HOKADA to your phone"}</strong>
        <span>Open it in one tap from your Home Screen, like any other app.</span>
      </div>
      <button type="button" className="notify-button" onClick={install} disabled={busy}>
        <Download size={16} />
        {busy ? "Opening…" : app === "rider" ? "Install HOKADA Rider" : "Install HOKADA"}
      </button>
    </section>
  );
}
