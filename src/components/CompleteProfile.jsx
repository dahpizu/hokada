import { useState } from "react";
import { ArrowRight, Bike, Phone, User } from "lucide-react";
import { supabase } from "../lib/supabase";

function normalizePhone(value) {
  const digits = value.replace(/\D/g, "");
  return digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
}

// One-time step for Google/Apple sign-ups, which don't share a phone number.
export default function CompleteProfile({ user, onDone }) {
  const metadata = user?.user_metadata || {};
  // Google gives a full name; start with its last word as the surname.
  const startName = String(metadata.full_name || metadata.name || "").trim().split(/\s+/).filter(Boolean);
  const [surname, setSurname] = useState(metadata.family_name || metadata.last_name || (startName.length > 1 ? startName.at(-1) : ""));
  const [firstName, setFirstName] = useState(
    metadata.given_name || metadata.first_name || (startName.length > 1 ? startName.slice(0, -1).join(" ") : startName[0] || "")
  );
  const fullName = [firstName.trim(), surname.trim()].filter(Boolean).join(" ");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event) {
    event.preventDefault();
    const localPhone = normalizePhone(phone);
    if (!surname.trim()) return setError("Enter your surname.");
    if (!firstName.trim()) return setError("Enter your first name.");
    if (!/^0[789]\d{9}$/.test(localPhone)) {
      return setError("Enter a valid Nigerian mobile number, e.g. 08012345678.");
    }

    try {
      setSaving(true);
      setError("");
      const { error: saveError } = await supabase.from("customer_profiles").upsert({
        id: user.id,
        full_name: fullName.trim().slice(0, 150),
        phone: localPhone,
        updated_at: new Date().toISOString(),
      });
      if (saveError) throw saveError;
      // Keep the names on the account too (emails greet people by first name).
      await supabase.auth
        .updateUser({ data: { full_name: fullName, first_name: firstName.trim(), last_name: surname.trim() } })
        .catch(() => {});
      onDone();
    } catch (saveError) {
      setError(saveError.message || "Could not save your details. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="app-shell auth-shell">
      <main className="auth-page">
        <div className="auth-brand">
          <div className="brand-icon">
            <Bike size={26} />
          </div>
          <div className="brand-text">
            <span>HOKADA</span>
            <small>FAST. SAFE. DELIVERED.</small>
          </div>
        </div>

        <section className="auth-card">
          <div className="auth-card-header">
            <span className="eyebrow">ONE LAST STEP</span>
            <h1>Add your phone number</h1>
            <p>Riders call this number when they are on the way to you.</p>
          </div>

          <form onSubmit={save} className="auth-form">
            <div className="name-pair">
              <div className="form-section">
                <label>Surname</label>
                <div className="input-with-icon">
                  <User size={19} />
                  <input
                    value={surname}
                    onChange={(event) => setSurname(event.target.value)}
                    placeholder="e.g. Bello"
                    autoComplete="family-name"
                  />
                </div>
              </div>
              <div className="form-section">
                <label>First name</label>
                <div className="input-with-icon">
                  <User size={19} />
                  <input
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                    placeholder="e.g. Ade"
                    autoComplete="given-name"
                  />
                </div>
              </div>
            </div>

            <div className="form-section">
              <label>Phone number</label>
              <div className="input-with-icon">
                <Phone size={19} />
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="08012345678"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={14}
                  autoFocus
                />
              </div>
            </div>

            {error && <div className="auth-message error">{error}</div>}

            <button type="submit" className="primary-button full-width auth-submit" disabled={saving}>
              {saving ? "Saving…" : "Continue"}
              <ArrowRight size={19} />
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
