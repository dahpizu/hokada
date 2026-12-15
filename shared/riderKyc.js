// Rider identity check ("KYC"), reviewed by HOKADA before approval.
// Sensitive data (NIN, ID and selfie photos, guarantor) is stored server-side
// only and shown to admins, never to customers.

export const KYC_STATUSES = Object.freeze(["incomplete", "submitted", "verified", "rejected"]);

export const ID_TYPES = Object.freeze({
  nin_slip: "NIN slip",
  national_id: "National ID card",
  drivers_licence: "Driver's licence",
  voters_card: "Voter's card",
  passport: "International passport",
});

export const KYC_DOCUMENTS = Object.freeze(["selfie", "id_front", "vehicle"]);

export const MIN_RIDER_AGE = 18;

// Nigerian mobile number → 0XXXXXXXXXX, or null.
export function normalizeNigerianPhone(value) {
  const digits = String(value || "").replace(/[\s()-]/g, "").replace(/^\+/, "");
  if (/^234[789][01]\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^0[789][01]\d{8}$/.test(digits)) return digits;
  return null;
}

export function maskNin(nin) {
  return typeof nin === "string" && nin.length === 11 ? `•••••••${nin.slice(-4)}` : "";
}

function text(value, min, max) {
  const clean = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return clean.length >= min && clean.length <= max ? clean : null;
}

function ageOn(dateOfBirth, now) {
  const [year, month, day] = dateOfBirth.split("-").map(Number);
  const today = new Date(now);
  let age = today.getUTCFullYear() - year;
  if (today.getUTCMonth() + 1 < month || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day)) age -= 1;
  return age;
}

// Validates the verification form. Returns { ok, value } or { ok: false, error }.
export function parseKyc(input, now = Date.now()) {
  const legalName = text(input?.legalName, 3, 150);
  if (!legalName || legalName.split(" ").length < 2) {
    return { ok: false, error: "Enter your full legal name as it appears on your ID (first and last name)." };
  }

  const dateOfBirth = typeof input?.dateOfBirth === "string" ? input.dateOfBirth : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(Date.parse(dateOfBirth))) {
    return { ok: false, error: "Enter your date of birth." };
  }
  const age = ageOn(dateOfBirth, now);
  if (age < MIN_RIDER_AGE) return { ok: false, error: `Riders must be at least ${MIN_RIDER_AGE} years old.` };
  if (age > 75) return { ok: false, error: "Check your date of birth." };

  const phone = normalizeNigerianPhone(input?.phone);
  if (!phone) return { ok: false, error: "Enter your phone number, e.g. 08012345678." };

  const homeAddress = text(input?.homeAddress, 10, 200);
  if (!homeAddress) return { ok: false, error: "Enter your full home address (street, area, state)." };

  const nin = String(input?.nin || "").replace(/\s+/g, "");
  if (!/^\d{11}$/.test(nin)) return { ok: false, error: "Your NIN must be 11 digits." };

  const idType = input?.idType;
  if (!Object.hasOwn(ID_TYPES, idType)) return { ok: false, error: "Choose the type of ID you're uploading." };

  const guarantorName = text(input?.guarantorName, 3, 150);
  const guarantorPhone = normalizeNigerianPhone(input?.guarantorPhone);
  const guarantorRelationship = text(input?.guarantorRelationship, 2, 60);
  const guarantorAddress = text(input?.guarantorAddress, 10, 200);
  if (!guarantorName || !guarantorPhone || !guarantorRelationship || !guarantorAddress) {
    return { ok: false, error: "Fill in your guarantor's name, phone, relationship and address." };
  }
  if (guarantorPhone === phone) return { ok: false, error: "Your guarantor must have a different phone number from you." };

  const emergencyName = text(input?.emergencyName, 3, 150);
  const emergencyPhone = normalizeNigerianPhone(input?.emergencyPhone);
  if (!emergencyName || !emergencyPhone) {
    return { ok: false, error: "Add an emergency contact (name and phone)." };
  }

  const plateNumber = text(input?.plateNumber, 0, 20);
  const licenceNumber = text(input?.licenceNumber, 0, 30);

  return {
    ok: true,
    value: {
      legalName,
      dateOfBirth,
      phone,
      homeAddress,
      nin,
      idType,
      guarantorName,
      guarantorPhone,
      guarantorRelationship,
      guarantorAddress,
      emergencyName,
      emergencyPhone,
      plateNumber: plateNumber ? plateNumber.toUpperCase() : null,
      licenceNumber: licenceNumber ? licenceNumber.toUpperCase() : null,
    },
  };
}
