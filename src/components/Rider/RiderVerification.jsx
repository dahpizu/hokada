import { useEffect, useRef, useState } from "react";
import HokadaLoader from "../HokadaLoader";
import { Bike, Camera, CheckCircle2, Clock3, IdCard, ImageUp, ShieldCheck, UserRound, Users } from "lucide-react";
import { riderSupabase } from "../../lib/supabase";
import { riderApiRequest } from "../../lib/riderApi";
import { compressPhoto } from "../../lib/compressPhoto";
import { ID_TYPES, parseKyc, vehicleNeedsPlate } from "../../../shared/riderKyc.js";
import CameraCapture from "./CameraCapture";
import { askFirst } from "../../lib/permissionPrimer";
import { clearDraft, loadPhotoDraft, loadTextDraft, savePhotoDraft, saveTextDraft } from "../../lib/formDraft";

import AddressMatches from "../AddressMatches";
import { matchAddresses, rememberTypedAddresses, typedAddresses } from "../../lib/addressMatches";

// An address box that offers addresses typed before on this phone.
function AddressInput({ value, onChange, ...props }) {
  const [focused, setFocused] = useState(false);
  const matches = focused ? matchAddresses(typedAddresses(), value) : [];
  return (
    <>
      <input
        {...props}
        value={value}
        onChange={onChange}
        autoComplete="off"
        onFocus={() => setFocused(true)}
        onBlur={() => window.setTimeout(() => setFocused(false), 180)}
      />
      <AddressMatches
        className="inline"
        matches={matches}
        onPick={(address) => {
          onChange({ target: { value: address } });
          setFocused(false);
        }}
      />
    </>
  );
}

const IN_PAGE_CAMERA = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

const BUCKET = "rider-documents";

const EMPTY = {
  legalSurname: "",
  legalFirstName: "",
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

const PHOTOS = {
  selfie: { kind: "selfie", label: "Your photo", hint: "A clear selfie: face the camera, no cap or sunglasses.", capture: "user" },
  vehicle: { kind: "vehicle", label: "Photo of your vehicle", hint: "Show the plate number if it has one.", capture: "environment" },
  id_front: { kind: "id_front", label: "Photo of your ID", hint: "The whole ID, readable, no glare.", capture: "environment" },
};

const FULL_FIELDS = ["idType", "guarantorRelationship", "guarantorAddress", "emergencyName", "emergencyPhone"];

// The server takes one legal name: first (and middle) names, then surname.
function withLegalName(form) {
  const legalName = [form.legalFirstName, form.legalSurname].map((part) => String(part || "").trim()).filter(Boolean).join(" ");
  return { ...form, legalName };
}

// Splits a saved legal name back into the two boxes (last word = surname).
function splitLegalName(legalName) {
  const words = String(legalName || "").trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { legalFirstName: words[0] || "", legalSurname: "" };
  return { legalFirstName: words.slice(0, -1).join(" "), legalSurname: words.at(-1) };
}

// "I'll add later": send the basic details, and keep whatever was saved before for the rest.
function basicOnly(form, saved) {
  const result = { ...form, nin: "" };
  for (const field of FULL_FIELDS) result[field] = saved?.[field] ?? "";
  return result;
}

// Email apps (Gmail, Yahoo…) and social apps open links in their own browser,
// which often can't use the camera.
const IN_APP_BROWSER =
  typeof navigator !== "undefined" &&
  /FBAN|FBAV|Instagram|Line\/|GSA\/|YahooMobile|YMobile|Snapchat|Twitter|; wv\)/i.test(navigator.userAgent || "");

function PhotoPicker({ item, file, uploaded, onPick, showTip }) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const galleryRef = useRef(null);
  const preview = file ? URL.createObjectURL(file) : null;
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);
  const pick = (event) => {
    onPick(item.kind, event.target.files?.[0] || null);
    event.target.value = "";
  };
  return (
    <div className={`kyc-photo ${file || uploaded ? "done" : ""}`} data-photo={item.kind}>
      <div className="kyc-photo-top">
        {preview ? <img src={preview} alt="" /> : <Camera size={22} />}
        <span>
          <strong>{item.label}</strong>
          {file ? "Photo ready ✓" : uploaded ? "Already sent ✓ (you can replace it)" : item.hint}
        </span>
      </div>
      <div className="kyc-photo-actions">
        {IN_PAGE_CAMERA ? (
          <button
            type="button"
            className="kyc-photo-button primary"
            onClick={async () => {
              const answer = await askFirst("camera");
              if (answer === "go") setCameraOpen(true);
              else if (answer === "alt") galleryRef.current?.click();
            }}
          >
            <Camera size={16} /> Take photo
          </button>
        ) : (
          <label className="kyc-photo-button primary">
            <Camera size={16} /> Take photo
            <input type="file" accept="image/*" capture={item.capture} hidden onChange={pick} />
          </label>
        )}
        <label className="kyc-photo-button">
          <ImageUp size={16} /> Choose from gallery
          <input ref={galleryRef} type="file" accept="image/*" hidden onChange={pick} />
        </label>
      </div>
      {cameraOpen && (
        <CameraCapture
          facing={item.capture}
          title={item.label}
          onClose={() => setCameraOpen(false)}
          onCapture={(photo) => {
            onPick(item.kind, photo);
            setCameraOpen(false);
          }}
        />
      )}
      {showTip && (
        <p className="kyc-photo-tip">
          Camera not working? Take the photo with your phone’s camera app, then tap{" "}
          <strong>Choose from gallery</strong>.
        </p>
      )}
    </div>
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
  const [addIdNow, setAddIdNow] = useState(false);
  // Half-filled form kept on this phone (not the NIN), so a reload doesn't wipe it.
  const [draftKey, setDraftKey] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const draftPhotos = useRef({});
  const formRef = useRef(null);
  const errorRef = useRef(null);
  const [justSent, setJustSent] = useState(false);

  // Bring any error into view so it can't be missed below the fold.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  useEffect(() => {
    let active = true;
    Promise.all([riderApiRequest("/api/rider/kyc"), riderSupabase.auth.getSession()])
      .then(async ([result, { data }]) => {
        if (!active) return;
        setStatus(result);
        if (result.fullCheckRequired || result.status === "verified" || result.details?.ninMasked) setAddIdNow(true);
        const details = result.details
          ? Object.fromEntries(Object.entries(result.details).filter(([key, value]) => key in EMPTY && value != null))
          : {};
        // Names: from the saved form, or else from what the rider typed at sign-up.
        const meta = data?.session?.user?.user_metadata || {};
        Object.assign(
          details,
          result.details?.legalName
            ? splitLegalName(result.details.legalName)
            : { legalFirstName: meta.first_name || "", legalSurname: meta.last_name || "" }
        );
        const userId = data?.session?.user?.id;
        const key = userId ? `hokada-rider-kyc-draft:${userId}` : null;
        const textDraft = key ? loadTextDraft(key) : null;
        const photoDraft = key ? await loadPhotoDraft(key) : {};
        if (!active) return;
        const draftForm = Object.fromEntries(
          Object.entries(textDraft?.form || {}).filter(([field, value]) => field in EMPTY && field !== "nin" && typeof value === "string")
        );
        const savedPhotos = Object.fromEntries(
          Object.entries(photoDraft).filter(([kind, blob]) => kind in PHOTOS && blob instanceof Blob)
        );
        draftPhotos.current = savedPhotos;
        setForm((previous) => ({ ...previous, ...details, ...draftForm, nin: "" }));
        setFiles(savedPhotos);
        setDraftRestored(Object.values(draftForm).some(Boolean) || Object.keys(savedPhotos).length > 0);
        setDraftKey(key);
      })
      .catch((loadError) => active && setError(loadError.message));
    return () => {
      active = false;
    };
  }, []);

  // Save typed details as they change (never the NIN).
  useEffect(() => {
    if (draftKey) saveTextDraft(draftKey, { form: { ...form, nin: "" }, savedAt: Date.now() });
  }, [draftKey, form]);

  function pickPhoto(kind, file) {
    setFiles((previous) => ({ ...previous, [kind]: file }));
    if (!draftKey) return;
    const keep = (blob) => {
      draftPhotos.current = { ...draftPhotos.current, [kind]: blob };
      if (!blob) delete draftPhotos.current[kind];
      savePhotoDraft(draftKey, draftPhotos.current);
    };
    if (!file) return keep(null);
    compressPhoto(file, 1400).then(keep).catch(() => {});
  }

  if (!status && !error) return <HokadaLoader compact message="Loading your verification…" />;

  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));
  const needsPlate = vehicleNeedsPlate(vehicleType);
  const fullRequired = Boolean(status?.fullCheckRequired);
  const wantId = fullRequired || addIdNow;
  const photoPicker = (kind) => (
    <PhotoPicker
      item={PHOTOS[kind]}
      file={files[kind]}
      uploaded={status?.documents?.[kind]}
      onPick={pickPhoto}
      showTip={kind === "selfie"}
    />
  );

  if (status?.status === "verified" && status.full) {
    return (
      <section className="kyc-card kyc-state verified">
        <CheckCircle2 size={30} />
        <strong>Your identity is verified</strong>
        <span>You can take shopping jobs as well as deliveries.</span>
      </section>
    );
  }

  if (status?.status === "verified" && !editing && !fullRequired) {
    return (
      <section className="kyc-card kyc-state verified">
        <CheckCircle2 size={30} />
        <strong>Basic check done ✓</strong>
        <span>
          {fullRequired
            ? "HOKADA now needs your NIN and ID. Add them to keep getting jobs."
            : "You can take delivery jobs. Add your NIN and ID to get shopping jobs too."}
        </span>
        <button type="button" className="rider-primary-button" onClick={() => { setAddIdNow(true); setEditing(true); }}>
          Add my NIN and ID
        </button>
      </section>
    );
  }

  if (status?.status === "submitted" && !editing) {
    return (
      <section className="kyc-card kyc-state waiting">
        {justSent ? <CheckCircle2 size={34} /> : <Clock3 size={30} />}
        <strong>{justSent ? "Sent ✓ We’re checking your details" : "We’re checking your details"}</strong>
        <span>HOKADA will review your details, usually within 24 hours. You’ll be notified when you’re approved.</span>
      </section>
    );
  }

  // Points at the first thing missing: scrolls to it, focuses it, and says what to do.
  function showProblem(message, element) {
    setError(message);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.focus?.({ preventScroll: true });
      element.classList.add("kyc-attention");
      setTimeout(() => element.classList.remove("kyc-attention"), 2400);
    }
  }

  function firstProblem() {
    const root = formRef.current;
    const field = (name) => root?.querySelector(`[name="${name}"]`);
    const photo = (kind) => root?.querySelector(`[data-photo="${kind}"]`);
    const hasPhoto = (kind) => Boolean(files[kind] || status?.documents?.[kind]);
    const checks = [
      ["legalSurname", "Enter your surname."],
      ["legalFirstName", "Enter your first name."],
      ["dateOfBirth", "Enter your date of birth."],
      ["phone", "Enter your phone number."],
      ["homeAddress", "Enter your home address."],
      ["photo:selfie", "Add your photo (selfie)."],
      ...(needsPlate ? [["plateNumber", "Enter your plate number."]] : []),
      ["photo:vehicle", "Add a photo of your vehicle."],
      ["guarantorName", "Enter your guarantor’s name."],
      ["guarantorPhone", "Enter your guarantor’s phone number."],
      ...(wantId
        ? [
            ...(status?.details?.ninMasked ? [] : [["nin", "Enter your NIN."]]),
            ["photo:id_front", "Add a photo of your ID."],
            ["guarantorRelationship", "Say how you know your guarantor."],
            ["guarantorAddress", "Enter your guarantor’s address."],
            ["emergencyName", "Add an emergency contact name."],
            ["emergencyPhone", "Add an emergency contact phone number."],
          ]
        : []),
    ];
    for (const [key, message] of checks) {
      if (key.startsWith("photo:")) {
        const kind = key.slice(6);
        if (!hasPhoto(kind)) return [message, photo(kind)];
      } else if (!String(form[key] || "").trim()) {
        return [message, field(key)];
      }
    }
    const parsed = parseKyc(withLegalName(wantId ? form : basicOnly(form, status?.details)), {
      full: fullRequired,
      vehicleType,
    });
    if (!parsed.ok && !(status?.details?.ninMasked && /NIN/.test(parsed.error))) return [parsed.error, null];
    if (!consent) return ["Tick the box to confirm your details are true.", root?.querySelector(".kyc-consent")];
    return null;
  }

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const problem = firstProblem();
    if (problem) {
      showProblem(...problem);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const photos = {};
      for (const item of Object.values(PHOTOS)) {
        const file = files[item.kind];
        if (!file || (item.kind === "id_front" && !wantId)) continue;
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
        body: JSON.stringify({ ...withLegalName(wantId ? form : basicOnly(form, status?.details)), photos }),
      });
      rememberTypedAddresses(form.homeAddress, form.guarantorAddress);
      setStatus((previous) => ({ ...previous, status: "submitted", reviewNote: null }));
      setJustSent(true);
      setEditing(false);
      setFiles({});
      draftPhotos.current = {};
      setDraftRestored(false);
      if (draftKey) clearDraft(draftKey);
      window.scrollTo(0, 0);
      onSubmitted?.();
    } catch (submitError) {
      setError(submitError.message || "Could not send your details.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="kyc-form" onSubmit={submit} noValidate ref={formRef}>
      <section className="kyc-intro">
        <ShieldCheck size={26} />
        <div>
          {status?.status === "incomplete" ? (
            <>
              <strong>Not done yet: fill in this form to get approved</strong>
              <span>
                You can't get jobs until you send this form and HOKADA approves you. It takes about 3 minutes: fill
                everything in, then tap <b>Send for verification</b> at the bottom. HOKADA usually approves within
                24 hours. Only HOKADA sees these details; customers never do.
              </span>
            </>
          ) : (
            fullRequired && status?.status === "verified" ? (
            <>
              <strong>Add your NIN and ID to keep getting jobs</strong>
              <span>
                HOKADA now needs your NIN and a photo of your ID. Add them below; you’ll get jobs again once
                HOKADA checks them. Only HOKADA sees these details; customers never do.
              </span>
            </>
            ) : (
            <>
              <strong>Verify your identity</strong>
              <span>
                HOKADA riders carry customers’ goods and money, so we check every rider. This takes about 3 minutes.
                Only HOKADA sees these details; customers never do.
              </span>
            </>
            )
          )}
        </div>
      </section>

      {draftRestored && (
        <p className="kyc-draft-note">
          ✓ We kept what you filled in before.{wantId ? " Type your NIN again: we don’t save it on your phone." : ""}
        </p>
      )}

      {IN_APP_BROWSER && (
        <p className="kyc-rejected">
          <strong>Tip:</strong> you opened HOKADA inside another app, where the camera may not work. Tap ⋯ or the
          menu and choose <strong>Open in Chrome</strong> or <strong>Open in Safari</strong>.
        </p>
      )}

      {status?.status === "rejected" && status.reviewNote && (
        <div className="kyc-rejected">
          <strong>HOKADA sent your details back. Please fix:</strong>
          <ul className="kyc-fix-list">
            {status.reviewNote.split(" • ").map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <span>Then tap “Send for verification” at the bottom.</span>
        </div>
      )}

      <section className="kyc-card">
        <h2>
          <UserRound size={18} /> About you
        </h2>
        <div className="name-pair">
          <label>
            Surname
            <input value={form.legalSurname} name="legalSurname" onChange={update("legalSurname")} autoComplete="family-name" required />
          </label>
          <label>
            First name
            <input value={form.legalFirstName} name="legalFirstName" onChange={update("legalFirstName")} autoComplete="given-name" required />
          </label>
        </div>
        <p className="kyc-hint">As on your ID. Add a middle name after your first name if you have one.</p>
        <label>
          Date of birth <span>(you must be 18 or older)</span>
          <input type="date" value={form.dateOfBirth || ""} name="dateOfBirth" onChange={update("dateOfBirth")} max={new Date().toISOString().slice(0, 10)} required />
        </label>
        <label>
          Phone number
          <input value={form.phone} name="phone" onChange={update("phone")} inputMode="tel" placeholder="08012345678" required />
        </label>
        <label>
          Home address
          <AddressInput value={form.homeAddress} name="homeAddress" onChange={update("homeAddress")} placeholder="Street, area, state" required />
        </label>
        <div className="kyc-photos">{photoPicker("selfie")}</div>
      </section>

      <section className="kyc-card">
        <h2>
          <Bike size={18} /> Your vehicle
        </h2>
        {needsPlate && (
          <>
            <label>
              Plate number
              <input value={form.plateNumber} name="plateNumber" onChange={update("plateNumber")} placeholder="e.g. LSR 123 AB" required />
            </label>
            <label>
              Rider’s permit / driver’s licence number <span>(if you have one)</span>
              <input value={form.licenceNumber} name="licenceNumber" onChange={update("licenceNumber")} />
            </label>
          </>
        )}
        <div className="kyc-photos">{photoPicker("vehicle")}</div>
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
          <input value={form.guarantorName} name="guarantorName" onChange={update("guarantorName")} required />
        </label>
        <label>
          Guarantor’s phone
          <input value={form.guarantorPhone} name="guarantorPhone" onChange={update("guarantorPhone")} inputMode="tel" required />
        </label>
      </section>

      {/* NIN and ID come only with the full check: after approval, or when Admin requires it. */}
      {wantId && (
        <section className="kyc-card">
          <h2>
            <IdCard size={18} /> NIN and ID
          </h2>
          {!fullRequired && <p className="kyc-hint">Needed for shopping jobs.</p>}
            <label>
              NIN (11 digits)
              <input
                value={form.nin}
                name="nin" onChange={update("nin")}
                inputMode="numeric"
                maxLength={13}
                placeholder={status?.details?.ninMasked || "e.g. 12345678901"}
                required={!status?.details?.ninMasked}
              />
            </label>
            <label>
              ID you’re uploading
              <select value={form.idType || "nin_slip"} name="idType" onChange={update("idType")}>
                {Object.entries(ID_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="kyc-photos">{photoPicker("id_front")}</div>
            <label>
              How you know your guarantor
              <input value={form.guarantorRelationship || ""} name="guarantorRelationship" onChange={update("guarantorRelationship")} placeholder="e.g. Uncle" required />
            </label>
            <label>
              Guarantor’s address
              <AddressInput value={form.guarantorAddress || ""} name="guarantorAddress" onChange={update("guarantorAddress")} required />
            </label>
            <h3 className="kyc-subhead">Emergency contact</h3>
            <label>
              Name
              <input value={form.emergencyName || ""} name="emergencyName" onChange={update("emergencyName")} required />
            </label>
            <label>
              Phone
              <input value={form.emergencyPhone || ""} name="emergencyPhone" onChange={update("emergencyPhone")} inputMode="tel" required />
            </label>
        </section>
      )}

      <label className="kyc-consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>
          I confirm these details are true. HOKADA may check them, contact my guarantor, and keep them safely as
          described in the Privacy Policy.
        </span>
      </label>

      {error && (
        <p className="kyc-error" ref={errorRef} role="alert">
          {error}
        </p>
      )}

      <button type="submit" className="rider-primary-button kyc-submit" disabled={saving}>
        {saving
          ? "Sending your details and photos…"
          : status?.status === "incomplete"
            ? "Finish and send for approval"
            : "Send for verification"}
      </button>
    </form>
  );
}
