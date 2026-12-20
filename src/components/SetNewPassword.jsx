import { useState } from "react";
import { ArrowRight, Bike, Eye, EyeOff, Lock } from "lucide-react";
import { isStrongPassword, PASSWORD_RULE } from "../lib/passwordRules";

// Shown after someone opens a password-reset email link. The link has
// already signed them in; here they choose the new password.
export default function SetNewPassword({ client, isRider = false, onDone }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event) {
    event.preventDefault();
    if (!isStrongPassword(password)) return setError(PASSWORD_RULE);
    if (password !== confirm) return setError("The two passwords don't match.");

    try {
      setSaving(true);
      setError("");
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;
      onDone();
    } catch (updateError) {
      setError(
        /expired|invalid|session/i.test(updateError?.message || "")
          ? "This reset link has expired. Go back to sign in and tap 'Forgot password?' again."
          : updateError?.message || "Could not save your new password. Please try again."
      );
    } finally {
      setSaving(false);
    }
  }

  const Toggle = show ? EyeOff : Eye;

  return (
    <div className="app-shell auth-shell">
      <main className="auth-page">
        <div className="auth-brand">
          <div className="brand-icon">
            <Bike size={26} />
          </div>
          <div className="brand-text">
            <span>{isRider ? "HOKADA RIDER" : "HOKADA"}</span>
            <small>FAST. SAFE. DELIVERED.</small>
          </div>
        </div>

        <section className="auth-card">
          <div className="auth-card-header">
            <span className="eyebrow">RESET PASSWORD</span>
            <h1>Choose a new password</h1>
            <p>{PASSWORD_RULE}</p>
          </div>

          <form onSubmit={save} className="auth-form">
            <div className="form-section">
              <label htmlFor="new-password">New password</label>
              <div className="input-with-icon">
                <Lock size={19} />
                <input
                  id="new-password"
                  type={show ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="At least 12 characters"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShow((value) => !value)}
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  <Toggle size={18} />
                </button>
              </div>
            </div>

            <div className="form-section">
              <label htmlFor="confirm-password">Type it again</label>
              <div className="input-with-icon">
                <Lock size={19} />
                <input
                  id="confirm-password"
                  type={show ? "text" : "password"}
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShow((value) => !value)}
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  <Toggle size={18} />
                </button>
              </div>
            </div>

            {error && <div className="auth-message error">{error}</div>}

            <button type="submit" className="primary-button full-width auth-submit" disabled={saving}>
              {saving ? "Saving..." : "Save new password"}
              <ArrowRight size={19} />
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
