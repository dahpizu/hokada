import { useEffect, useState } from "react";
import { Camera, CheckCircle2, Clock3, IdCard, ShieldCheck, UserRound, Users } from "lucide-react";
import { riderSupabase } from "../../lib/supabase";
import { riderApiRequest } from "../../lib/riderApi";
import { compressPhoto } from "../../lib/compressPhoto";
import { ID_TYPES } from "../../../shared/riderKyc.js";

const BUCKET = "rider-documents";

const EMPTY = {
  legalName: "",
  dateOfBirth: "",
  phone: "",
  homeAddress: "",
  nin: "",
  idType: "nin_slip",
  licenceNumber: "",
  plateNumber: "",
  guarantorName: "",
  guarantorPhone: "",
  guarantorRelationship: "",
  guarantorAddress: "",
  emergencyName: "",
  emergencyPhone: "",
};

const PHOTOS = [
  { kind: "selfie", label: "Your photo", hint: "A clear selfie: face the camera, no cap or sunglasses.", capture: "user" },
  { kind: "id_front", label: "Photo of your ID", hint: "The whole ID, readable, no glare.", capture: "environment" },
  { kind: "vehicle", label: "Photo of your vehicle", hint: "Show the plate number if it has one.", capture: "environment" },
];

function PhotoPicker({ item, file, uploaded, onPick }) {
  const preview = file ? URL.createObjectURL(file) : null;
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);
  return (
    <label className={`kyc-photo ${file || uploaded ? "done" : ""}`}>
      {preview ? <img src={preview} alt="" /> : <Camera size={22} />}
      <span>
        <strong>{item.label}</strong>
        {file ? "Photo ready ✓" : uploaded ? "Already sent ✓ (tap to replace)" : item.hint}
      </span>
      <input
        type="file"
        accept="image/*"
        capture={item.capture}
        hidden
        onChange={(event) => onPick(item.kind, event.target.files?.[0] || null)}
      />
    </label>
  );
}

// Identity check new riders complete before HOKADA approves them.
export default function RiderVerification({ vehicleType, onSubmitted }) {
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [files, setFiles] = useState({});
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let active = true;
    riderApiRequest("/api/rider/kyc")
      .then((result) => {
        if (!active) return;
        setStatus(result);
        if (result.details) {
          const details = Object.fromEntries(
            Object.entries(result.details).filter(([key, value]) => key in EMPTY && value != null)
          );
          setForm((previous) => ({ ...previous, ...details, nin: "" }));
        }
      })
      .catch((loadError) => active && setError(loadError.message));
    return () => {
      active = false;
    };
  }, []);

  if (!status && !error) return <p className="kyc-loading">Loading your verification…</p>;

  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));
  const bicycle = vehicleType === "bicycle";

  if (status?.status === "verified") {
    return (
      <section className="kyc-card kyc-state verified">
        <CheckCircle2 size={30} />
        <strong>Your identity is verified</strong>
        <span>You can take shopping jobs as well as deliveries.</span>
      </section>
    );
  }

  if (status?.status === "submitted" && !editing) {
    return (
      <section className="kyc-card kyc-state waiting">
        <Clock3 size={30} />
        <strong>We’re checking your details</strong>
        <span>
          HOKADA will review your ID and call your guarantor, usually within 24 hours. You’ll get a notification
          when you’re approved.
        </span>
        <button type="button" className="rider-secondary-button" onClick={() => setEditing(true)}>
          Edit my details
        </button>
      </section>
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (!consent) {
      setError("Tick the box to confirm your details are true.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const photos = {};
      for (const item of PHOTOS) {
        const file = files[item.kind];
        if (!file) continue;
        const blob = await compressPhoto(file, 1400);
        const { path, token } = await riderApiRequest("/api/rider/kyc/upload", {
          method: "POST",
          body: JSON.stringify({ kind: item.kind, contentType: "image/jpeg" }),
        });
        const { error: uploadError } = await riderSupabase.storage
          .from(BUCKET)
          .uploadToSignedUrl(path, token, blob, { contentType: "image/jpeg" });
        if (uploadError) throw uploadError;
        photos[item.kind] = path;
      }

      await riderApiRequest("/api/rider/kyc", {
        method: "POST",
        body: JSON.stringify({ ...form, photos }),
      });
      setStatus((previous) => ({ ...previous, status: "submitted", reviewNote: null }));
      setEditing(false);
      setFiles({});
      window.scrollTo(0, 0);
      onSubmitted?.();
    } catch (submitError) {
      setError(submitError.message || "Could not send your details.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="kyc-form" onSubmit={submit}>
      <section className="kyc-intro">
        <ShieldCheck size={26} />
        <div>
          <strong>Verify your identity</strong>
          <span>
            HOKADA riders carry customers’ goods and money, so we check every rider. This takes about 5 minutes.
            Only HOKADA sees these details; customers never do.
          </span>
        </div>
      </section>

      {status?.status === "rejected" && status.reviewNote && (
        <p className="kyc-rejected">
          <strong>Please fix this:</strong> {status.reviewNote}
        </p>
      )}

      <section className="kyc-card">
        <h2>
          <UserRound size={18} /> About you
        </h2>
        <label>
          Full legal name (as on your ID)
          <input value={form.legalName} onChange={update("legalName")} autoComplete="name" required />
        </label>
        <label>
          Date of birth
          <input type="date" value={form.dateOfBirth} onChange={update("dateOfBirth")} required />
        </label>
        <label>
          Phone number
          <input value={form.phone} onChange={update("phone")} inputMode="tel" placeholder="08012345678" required />
        </label>
        <label>
          Home address
          <input value={form.homeAddress} onChange={update("homeAddress")} placeholder="Street, area, state" required />
        </label>
      </section>

      <section className="kyc-card">
        <h2>
          <IdCard size={18} /> ID and photos
        </h2>
        <label>
          NIN (11 digits)
          <input
            value={form.nin}
            onChange={update("nin")}
            inputMode="numeric"
            maxLength={13}
            placeholder={status?.details?.ninMasked || "e.g. 12345678901"}
            required
          />
        </label>
        <label>
          ID you’re uploading
          <select value={form.idType} onChange={update("idType")}>
            {Object.entries(ID_TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {!bicycle && (
          <>
            <label>
              Plate number
              <input value={form.plateNumber} onChange={update("plateNumber")} placeholder="e.g. LSR 123 AB" />
            </label>
            <label>
              Rider’s permit / driver’s licence number <span>(if you have one)</span>
              <input value={form.licenceNumber} onChange={update("licenceNumber")} />
            </label>
          </>
        )}
        <div className="kyc-photos">
          {PHOTOS.map((item) => (
            <PhotoPicker
              key={item.kind}
              item={item}
              file={files[item.kind]}
              uploaded={status?.documents?.[item.kind]}
              onPick={(kind, file) => setFiles((previous) => ({ ...previous, [kind]: file }))}
            />
          ))}
        </div>
      </section>

      <section className="kyc-card">
        <h2>
          <Users size={18} /> Guarantor
        </h2>
        <p className="kyc-hint">
          Someone who knows you well and will vouch for you, e.g. a parent, relative, employer or religious
          leader. HOKADA will call them.
        </p>
        <label>
          Guarantor’s full name
          <input value={form.guarantorName} onChange={update("guarantorName")} required />
        </label>
        <label>
          Guarantor’s phone
          <input value={form.guarantorPhone} onChange={update("guarantorPhone")} inputMode="tel" required />
        </label>
        <label>
          How you know them
          <input value={form.guarantorRelationship} onChange={update("guarantorRelationship")} placeholder="e.g. Uncle" required />
        </label>
        <label>
          Guarantor’s address
          <input value={form.guarantorAddress} onChange={update("guarantorAddress")} required />
        </label>
      </section>

      <section className="kyc-card">
        <h2>Emergency contact</h2>
        <label>
          Name
          <input value={form.emergencyName} onChange={update("emergencyName")} required />
        </label>
        <label>
          Phone
          <input value={form.emergencyPhone} onChange={update("emergencyPhone")} inputMode="tel" required />
        </label>
      </section>

      <label className="kyc-consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>
          I confirm these details are true. HOKADA may check them, contact my guarantor, and keep them safely as
          described in the Privacy Policy.
        </span>
      </label>

      {error && <p className="kyc-error">{error}</p>}

      <button type="submit" className="rider-primary-button kyc-submit" disabled={saving}>
        {saving ? "Sending…" : "Send for verification"}
      </button>
    </form>
  );
}
