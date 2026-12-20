import { useCallback, useEffect, useState } from "react";
import { ScanFace, Trash2, X } from "lucide-react";
import {
  biometricName,
  listPasskeys,
  passkeyChoice,
  passkeysSupported,
  removePasskey,
  savePasskeyChoice,
  signInWithPasskey,
  turnOnPasskey,
} from "../lib/passkeys";

// On the sign-in screen: "Sign in with Face ID", once it's been turned on here.
export function PasskeySignIn({ client, app }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!passkeysSupported() || passkeyChoice(app) !== "on") return null;
  const name = biometricName();

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      await signInWithPasskey(client, app);
    } catch (signInError) {
      setError(signInError.message === "Cancelled." ? "" : signInError.message);
      setBusy(false);
    }
  }

  return (
    <div className={`passkey-signin passkey-${app}`}>
      <button type="button" className="passkey-signin-button" onClick={signIn} disabled={busy}>
        <ScanFace size={22} />
        {busy ? "Signing in…" : `Sign in with ${name}`}
      </button>
      {error && (
        <p className="passkey-error" role="alert">
          {error}
        </p>
      )}
      <p className="passkey-or">or use your email and password</p>
    </div>
  );
}

// After signing in: offer Face ID once per device.
export function PasskeyOffer({ client, app }) {
  const [open, setOpen] = useState(() => passkeysSupported() && !passkeyChoice(app));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return null;
  const name = biometricName();

  function notNow() {
    savePasskeyChoice(app, "skipped");
    setOpen(false);
  }

  async function turnOn() {
    setBusy(true);
    setError("");
    try {
      await turnOnPasskey(client, app);
      setOpen(false);
    } catch (turnOnError) {
      setError(turnOnError.message === "Cancelled." ? "" : turnOnError.message);
      setBusy(false);
    }
  }

  return (
    <div className="passkey-offer-backdrop" role="dialog" aria-modal="true" aria-labelledby="passkey-offer-title">
      <div className={`passkey-offer passkey-${app}`}>
        <button type="button" className="passkey-offer-close" onClick={notNow} aria-label="Not now">
          <X size={18} />
        </button>
        <span className="passkey-offer-icon">
          <ScanFace size={34} />
        </span>
        <h2 id="passkey-offer-title">Sign in with {name}?</h2>
        <p>Next time, just look at your phone (or touch the sensor) instead of typing your password.</p>
        {error && (
          <p className="passkey-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="passkey-primary" onClick={turnOn} disabled={busy}>
          {busy ? "Setting up…" : `Turn on ${name}`}
        </button>
        <button type="button" className="passkey-secondary" onClick={notNow} disabled={busy}>
          Not now
        </button>
        <small>You can always sign in with your password too.</small>
      </div>
    </div>
  );
}

// In Profile: turn on, see devices, remove.
export function PasskeySettings({ client, app }) {
  const [keys, setKeys] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const supported = passkeysSupported();
  const name = biometricName();

  const load = useCallback(async () => {
    try {
      setKeys(await listPasskeys(client));
    } catch (loadError) {
      setError(loadError.message);
      setKeys([]);
    }
  }, [client]);

  useEffect(() => {
    load();
  }, [load]);

  async function turnOn() {
    setBusy("add");
    setError("");
    setMessage("");
    try {
      await turnOnPasskey(client, app);
      setMessage(`${name} is on. Next time, tap “Sign in with ${name}”.`);
      await load();
    } catch (turnOnError) {
      if (turnOnError.message !== "Cancelled.") setError(turnOnError.message);
    } finally {
      setBusy("");
    }
  }

  async function remove(key) {
    if (!window.confirm(`Stop ${key.device_name} signing in with Face ID / fingerprint?`)) return;
    setBusy(key.id);
    setError("");
    setMessage("");
    try {
      await removePasskey(client, key.id, { lastOne: (keys || []).length <= 1 });
      const left = (keys || []).filter((item) => item.id !== key.id);
      setKeys(left);
      if (left.length === 0) savePasskeyChoice(app, null);
    } catch (removeError) {
      setError(removeError.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={`passkey-settings passkey-${app}`}>
      <div className="passkey-settings-head">
        <span className="passkey-offer-icon small">
          <ScanFace size={22} />
        </span>
        <div>
          <h3>Sign in with {name}</h3>
          <p>Skip typing your password on this device.</p>
        </div>
      </div>

      {keys === null ? (
        <p className="passkey-muted">Loading…</p>
      ) : (
        keys.length > 0 && (
          <ul className="passkey-list">
            {keys.map((key) => (
              <li key={key.id}>
                <span>
                  <strong>{key.device_name}</strong>
                  <small>
                    Added {new Date(key.created_at).toLocaleDateString()}
                    {key.last_used_at ? ` · last used ${new Date(key.last_used_at).toLocaleDateString()}` : ""}
                  </small>
                </span>
                <button
                  type="button"
                  onClick={() => remove(key)}
                  disabled={busy === key.id}
                  aria-label={`Remove ${key.device_name}`}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {message && <p className="passkey-ok">{message}</p>}
      {error && (
        <p className="passkey-error" role="alert">
          {error}
        </p>
      )}

      {supported ? (
        <button type="button" className="passkey-primary" onClick={turnOn} disabled={busy === "add"}>
          {busy === "add" ? "Setting up…" : keys?.length ? `Add this device` : `Turn on ${name}`}
        </button>
      ) : (
        <p className="passkey-muted">This browser can't use Face ID or fingerprint sign-in.</p>
      )}
    </section>
  );
}
