import { useEffect, useState } from "react";
import { PET_RIDER_SHARE } from "../../../shared/pricing.js";
import { LegalLink } from "../LegalSheet";
import { Bike, FileText, LogOut, Pencil, Phone, ShieldCheck, Star, User } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";
import { supportWhatsAppLink } from "../../../shared/support.js";
import { WhatsAppIcon } from "../WhatsAppButton";
import NotificationPrompt from "../NotificationPrompt";
import DeleteAccount from "../DeleteAccount";
import VerificationLevel from "./VerificationLevel";
import { PasskeySettings } from "../PasskeyButtons";
import { riderSupabase } from "../../lib/supabase";

// "I carry pets": only riders who switch it on get pet deliveries.
function PetSwitch({ profile, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const on = Boolean(profile?.carries_pets);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      const result = await riderApiRequest("/api/rider/pets", {
        method: "POST",
        body: JSON.stringify({ carries: !on }),
      });
      onSaved?.({ ...profile, carries_pets: result.carries_pets });
    } catch (petError) {
      setError(petError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rider-panel pet-switch">
      <div className="pet-switch-row">
        <div>
          <strong>🐾 I carry pets</strong>
          <p>
            Get pet deliveries (cats, puppies, small dogs) in a closed carrier. They pay much more than parcels, and you get {Math.round(PET_RIDER_SHARE * 100)}% of the fee.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          className={`pet-toggle ${on ? "on" : ""}`}
          disabled={busy}
          onClick={toggle}
          aria-label="I carry pets"
        >
          <i />
        </button>
      </div>
      {error && <p className="rider-panel-error">{error}</p>}
    </section>
  );
}

const APPROVAL_LABELS = {
  approved: { label: "Approved", tone: "approved" },
  pending: { label: "Waiting for approval", tone: "pending" },
  rejected: { label: "Not approved", tone: "rejected" },
};


function emptyForm(profile) {
  return {
    fullName: profile?.full_name || "",
    phone: profile?.phone || "",
    bikeModel: profile?.bike_model || "",
    plateNumber: profile?.plate_number || "",
  };
}

export default function RiderProfilePage({
  profile,
  vehicle,
  email,
  onSaved,
  onLogout,
  onAccountDeleted,
  onOpenEarnings,
  onOpenVerify,
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => emptyForm(profile));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const approval = APPROVAL_LABELS[profile?.approval_status] || APPROVAL_LABELS.pending;
  const detailsMissing = !profile?.phone;
  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));

  function startEditing() {
    setForm(emptyForm(profile));
    setError("");
    setSaved(false);
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const result = await riderApiRequest("/api/rider/profile/details", {
        method: "POST",
        body: JSON.stringify(form),
      });
      onSaved(result.profile);
      setEditing(false);
      setSaved(true);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rider-profile-page">
      <section className="rider-profile-hero">
        <div className="rider-profile-hero-avatar">
          <User size={30} />
        </div>
        <h1>{profile?.full_name || "HOKADA Rider"}</h1>
        <p>{email}</p>
        <div className="rider-profile-badges">
          <span className={`rider-approval ${approval.tone}`}>
            <ShieldCheck size={14} /> {approval.label}
          </span>
          <span className="rider-approval neutral">
            <Star size={14} />{" "}
            {profile?.rating_count > 0
              ? `${Number(profile.rating).toFixed(1)} · ${profile.rating_count} rating${profile.rating_count === 1 ? "" : "s"}`
              : "No ratings yet"}
          </span>
        </div>
        <div className="rider-profile-numbers">
          <div>
            <strong>{profile?.jobs_done ?? profile?.total_deliveries ?? 0}</strong>
            <span>Deliveries</span>
          </div>
          <div>
            <strong>{vehicle ? vehicle.emoji : "🏍️"}</strong>
            <span>{vehicle?.label || "Motorcycle"}</span>
          </div>
          <div>
            <strong>{vehicle?.maxKm ? `${vehicle.maxKm} km` : "Any"}</strong>
            <span>Job distance</span>
          </div>
        </div>
      </section>

      {profile?.approval_status === "approved" && (
        <VerificationLevel profile={profile} onOpenEarnings={onOpenEarnings} onOpenVerify={onOpenVerify} />
      )}

      {profile?.approval_status === "approved" && profile?.can_carry_pets && (
        <PetSwitch profile={profile} onSaved={onSaved} />
      )}

      <div className="rider-panel">
        <PasskeySettings client={riderSupabase} app="rider" />
      </div>

      {detailsMissing && !editing && (
        <button type="button" className="rider-profile-alert" onClick={startEditing}>
          Add your phone number so customers and HOKADA can reach you →
        </button>
      )}

      <section className="rider-panel">
        <div className="rider-panel-header">
          <h2>My details</h2>
          {!editing && (
            <button type="button" className="rider-text-button" onClick={startEditing}>
              <Pencil size={15} /> Edit
            </button>
          )}
        </div>

        {saved && !editing && <p className="rider-panel-success">Your details were saved.</p>}

        {editing ? (
          <form className="rider-details-form" onSubmit={save}>
            <label>
              Full name
              <input
                value={form.fullName}
                onChange={update("fullName")}
                maxLength={150}
                autoComplete="name"
                readOnly={Boolean(profile?.name_locked)}
                required
              />
              {profile?.name_locked ? (
                <small className="name-locked-note">
                  {profile?.name_changed_at
                    ? "You’ve already changed your name once. To change it again, contact HOKADA support."
                    : "Your name is checked against your ID and bank. To change it, contact HOKADA support."}
                </small>
              ) : (
                <small className="name-locked-note">You can change your name once. Use your name exactly as on your ID.</small>
              )}
            </label>
            <label>
              Phone number
              <input
                value={form.phone}
                onChange={update("phone")}
                inputMode="tel"
                autoComplete="tel"
                placeholder="e.g. 08012345678"
                required
              />
            </label>
            <label>
              Bike model <span>(optional)</span>
              <input value={form.bikeModel} onChange={update("bikeModel")} maxLength={80} placeholder="e.g. Bajaj Boxer" />
            </label>
            <label>
              Plate number <span>(optional)</span>
              <input value={form.plateNumber} onChange={update("plateNumber")} maxLength={20} placeholder="e.g. LSR 123 AB" />
            </label>
            {error && <p className="rider-panel-error">{error}</p>}
            <div className="rider-bank-actions">
              <button type="button" className="rider-secondary-button" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="submit" className="rider-primary-button" disabled={saving}>
                {saving ? "Saving…" : "Save details"}
              </button>
            </div>
          </form>
        ) : (
          <dl className="rider-details-list">
            <div>
              <dt>
                <Phone size={15} /> Phone
              </dt>
              <dd>{profile?.phone || "Not added"}</dd>
            </div>
            <div>
              <dt>
                <Bike size={15} /> Vehicle
              </dt>
              <dd>
                {[vehicle ? `${vehicle.emoji} ${vehicle.label}` : null, profile?.bike_model].filter(Boolean).join(" · ") ||
                  "Not added"}
              </dd>
            </div>
            <div>
              <dt>
                <FileText size={15} /> Plate number
              </dt>
              <dd>{profile?.plate_number || "Not added"}</dd>
            </div>
          </dl>
        )}
        <p className="rider-panel-note">
          To change your vehicle type (bicycle, scooter, ladies bike or motorcycle), message HOKADA support.
        </p>
      </section>

      <RiderReviews />

      <NotificationPrompt app="rider" apiRequest={riderApiRequest} />

      <section className="rider-panel rider-links">
        <a href={supportWhatsAppLink("Hello HOKADA, I'm a rider and I need help.")} target="_blank" rel="noopener noreferrer">
          <span className="whatsapp-inline">
            <WhatsAppIcon size={18} />
          </span>
          <span>
            <strong>Help & support</strong>
            Chat with HOKADA on WhatsApp
          </span>
        </a>
        <LegalLink page="terms" className="rider-link-row">
          <FileText size={18} />
          <span>
            <strong>Terms of service</strong>
            How HOKADA works for riders
          </span>
        </LegalLink>
        <LegalLink page="privacy" className="rider-link-row">
          <ShieldCheck size={18} />
          <span>
            <strong>Privacy policy</strong>
            How we handle your data
          </span>
        </LegalLink>
      </section>

      <button type="button" className="rider-logout-full" onClick={onLogout}>
        <LogOut size={18} />
        Log out
      </button>

      <DeleteAccount apiRequest={riderApiRequest} isRider onDeleted={onAccountDeleted} />
      <p className="app-build-label">App version: {typeof __APP_BUILD__ === "string" ? __APP_BUILD__ : "dev"}</p>
    </div>
  );
}

function ReviewStars({ value }) {
  return (
    <span className="rate-stars-static" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={15} className={n <= value ? "on" : ""} />
      ))}
    </span>
  );
}

// What customers said. Customers stay anonymous.
function RiderReviews() {
  const [reviews, setReviews] = useState(null);

  useEffect(() => {
    let active = true;
    riderApiRequest("/api/rider/ratings")
      .then((result) => active && setReviews(result))
      .catch(() => active && setReviews(null));
    return () => {
      active = false;
    };
  }, []);

  if (!reviews) return null;

  return (
    <section className="rider-panel">
      <div className="rider-panel-header">
        <h2>Reviews</h2>
        {reviews.count > 0 && (
          <span className="rider-reviews-average">
            ★ {Number(reviews.average).toFixed(1)} · {reviews.count}
          </span>
        )}
      </div>
      {reviews.recent.length === 0 ? (
        <p className="rider-panel-note">
          No reviews yet. Customers can rate you after each delivery. Be on time, keep items safe and keep
          customers updated in the chat.
        </p>
      ) : (
        <ul className="rider-reviews">
          {reviews.recent.map((review) => (
            <li key={review.created_at}>
              <div>
                <ReviewStars value={review.stars} />
                <small>
                  {new Date(review.created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}
                </small>
              </div>
              {review.tags?.length > 0 && (
                <div className="rider-review-tags">
                  {review.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              )}
              {review.comment && <p>“{review.comment}”</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
