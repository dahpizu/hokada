import { useEffect, useState } from "react";
import { KeyRound, Smartphone } from "lucide-react";
import QRCode from "qrcode";
import { supabase } from "../../lib/supabase";

// Supabase's own QR picture is raw SVG text that some browsers won't show,
// so draw a clean QR picture from the authenticator link instead.
async function qrPicture(totp) {
  if (totp?.uri) {
    try {
      return await QRCode.toDataURL(totp.uri, { width: 480, margin: 1, errorCorrectionLevel: "M" });
    } catch {
      // Fall back to Supabase's picture below.
    }
  }
  const raw = String(totp?.qr_code || "");
  const comma = raw.indexOf(",");
  if (raw.startsWith("data:image/svg+xml") && comma > 0 && !/;base64,/.test(raw.slice(0, comma + 1))) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw.slice(comma + 1))}`;
  }
  return raw;
}

/*
 * Two-step login for the admin: the first time, scan a QR code with an
 * authenticator app; after that, enter the 6-digit code at each sign-in.
 */
export default function AdminTwoStep({ email, onDone, onSignOut, leaveLabel = "Sign out" }) {
  const [factorId, setFactorId] = useState(null);
  const [setup, setSetup] = useState(null); // { qr, secret } while setting up
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function prepare() {
      try {
        const { data, error: listError } = await supabase.auth.mfa.listFactors();
        if (listError) throw listError;
        const verified = (data?.totp || []).find((factor) => factor.status === "verified");
        if (verified) {
          if (active) setFactorId(verified.id);
          return;
        }
        // Clear any half-finished setup, then start a new one.
        for (const factor of data?.all || []) {
          if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
        const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: `HOKADA Admin ${new Date().toISOString().slice(0, 10)}`,
          issuer: "HOKADA Admin",
        });
        if (enrollError) throw enrollError;
        if (active) {
          setFactorId(enrolled.id);
          setSetup({ qr: await qrPicture(enrolled.totp), secret: enrolled.totp.secret });
        }
      } catch (prepareError) {
        if (active) setError(prepareError.message || "Could not start two-step login.");
      } finally {
        if (active) setLoading(false);
      }
    }
    prepare();
    return () => {
      active = false;
    };
  }, []);

  async function verify(event) {
    event.preventDefault();
    if (saving || !factorId) return;
    const clean = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(clean)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setSaving(true);
    setError("");
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
    if (verifyError) {
      setError(/invalid|expired/i.test(verifyError.message) ? "That code is wrong or expired. Use the newest code." : verifyError.message);
      setSaving(false);
      setCode("");
      return;
    }
    onDone();
  }

  if (loading) return <p className="admin-empty">Preparing two-step login…</p>;

  return (
    <form className="admin-signin admin-two-step" onSubmit={verify}>
      {setup ? (
        <>
          <p className="admin-two-step-intro">
            <Smartphone size={18} />
            <strong>Set up two-step login (one time)</strong>
          </p>
          <ol className="admin-two-step-steps">
            <li>
              Install <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> on your
              phone.
            </li>
            <li>In the app, tap <strong>+</strong> and scan this code:</li>
          </ol>
          <img className="admin-two-step-qr" src={setup.qr} alt="QR code for your authenticator app" />
          <details className="admin-two-step-secret">
            <summary>Can’t scan? Enter this key instead</summary>
            <code>{setup.secret}</code>
          </details>
          <p className="admin-two-step-note">3. Type the 6-digit code the app shows:</p>
        </>
      ) : (
        <p className="admin-two-step-intro">
          <KeyRound size={18} />
          <span>
            Open your authenticator app and enter the 6-digit <strong>HOKADA Admin</strong> code for {email}.
          </span>
        </p>
      )}
      <label>
        6-digit code
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/[^\d\s]/g, "").slice(0, 7))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          autoFocus
          required
        />
      </label>
      {error && <p className="admin-signin-error">{error}</p>}
      <button type="submit" className="primary-button full-width" disabled={saving || !factorId}>
        {saving ? "Checking…" : setup ? "Turn on two-step login" : "Continue"}
      </button>
      <button type="button" className="admin-gate-link admin-two-step-out" onClick={onSignOut}>
        {leaveLabel}
      </button>
    </form>
  );
}
