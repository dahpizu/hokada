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

// Vehicles that must show a number plate (everything with an engine).
export function vehicleNeedsPlate(vehicleType) {
  return vehicleType !== "bicycle";
}

/*
 * Two levels of rider check:
 *  - basic: name, phone, home address, selfie, vehicle (+ plate), guarantor name and phone.
 *  - full:  basic + NIN, ID photo, date of birth (18+), guarantor relationship and
 *           address, emergency contact. Shopping jobs need the full check.
 */
export const FULL_CHECK_ITEMS = Object.freeze({
  nin: "NIN",
  id_type: "ID type",
  id_front_path: "ID photo",
  date_of_birth: "date of birth",
  guarantor_relationship: "guarantor relationship",
  guarantor_address: "guarantor address",
  emergency_name: "emergency contact",
  emergency_phone: "emergency contact phone",
});

// What a saved rider_kyc row still needs for the full check (empty = full).
export function missingFullCheck(row) {
  if (!row) return [...new Set(Object.values(FULL_CHECK_ITEMS))];
  return [...new Set(Object.entries(FULL_CHECK_ITEMS).filter(([column]) => !row[column]).map(([, label]) => label))];
}

export function isFullKyc(row) {
  return missingFullCheck(row).length === 0;
}

/*
 * Validates the verification form. Returns { ok, value } or { ok: false, error }.
 * full: require every full-check field (otherwise they're optional, but checked if given).
 */
export function parseKyc(input, { full = true, vehicleType = null, now = Date.now() } = {}) {
  const legalName = text(input?.legalName, 3, 150);
  if (!legalName || legalName.split(" ").length < 2) {
    return { ok: false, error: "Enter your full legal name as it appears on your ID (first and last name)." };
  }

  const phone = normalizeNigerianPhone(input?.phone);
  if (!phone) return { ok: false, error: "Enter your phone number, e.g. 08012345678." };

  const homeAddress = text(input?.homeAddress, 10, 200);
  if (!homeAddress) return { ok: false, error: "Enter your full home address (street, area, state)." };

  const plateNumber = text(input?.plateNumber, 0, 20);
  if (vehicleType && vehicleNeedsPlate(vehicleType) && (!plateNumber || plateNumber.length < 4)) {
    return { ok: false, error: "Enter your vehicle's plate number." };
  }
  const licenceNumber = text(input?.licenceNumber, 0, 30);

  const guarantorName = text(input?.guarantorName, 3, 150);
  const guarantorPhone = normalizeNigerianPhone(input?.guarantorPhone);
  if (!guarantorName || !guarantorPhone) {
    return { ok: false, error: "Fill in your guarantor's name and phone number." };
  }
  if (guarantorPhone === phone) return { ok: false, error: "Your guarantor must have a different phone number from you." };

  // Full-check fields: required when full, otherwise optional but must be valid if filled in.
  const dateOfBirth = typeof input?.dateOfBirth === "string" ? input.dateOfBirth.trim() : "";
  if (dateOfBirth || full) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(Date.parse(dateOfBirth))) {
      return { ok: false, error: "Enter your date of birth." };
    }
    const age = ageOn(dateOfBirth, now);
    if (age < MIN_RIDER_AGE) return { ok: false, error: `Riders must be at least ${MIN_RIDER_AGE} years old.` };
    if (age > 75) return { ok: false, error: "Check your date of birth." };
  }

  const nin = String(input?.nin || "").replace(/\s+/g, "");
  if ((nin || full) && !/^\d{11}$/.test(nin)) return { ok: false, error: "Your NIN must be 11 digits." };

  const idType = input?.idType || null;
  if ((idType || full) && !Object.hasOwn(ID_TYPES, idType)) {
    return { ok: false, error: "Choose the type of ID you're uploading." };
  }

  const relationshipRaw = typeof input?.guarantorRelationship === "string" ? input.guarantorRelationship.trim() : "";
  const guarantorRelationship = text(input?.guarantorRelationship, 2, 60);
  if ((relationshipRaw || full) && !guarantorRelationship) {
    return { ok: false, error: "Say how you know your guarantor, e.g. Uncle." };
  }
  const addressRaw = typeof input?.guarantorAddress === "string" ? input.guarantorAddress.trim() : "";
  const guarantorAddress = text(input?.guarantorAddress, 10, 200);
  if ((addressRaw || full) && !guarantorAddress) {
    return { ok: false, error: "Enter your guarantor's full address." };
  }

  const emergencyNameRaw = typeof input?.emergencyName === "string" ? input.emergencyName.trim() : "";
  const emergencyPhoneRaw = typeof input?.emergencyPhone === "string" ? input.emergencyPhone.trim() : "";
  const emergencyName = text(input?.emergencyName, 3, 150);
  const emergencyPhone = normalizeNigerianPhone(input?.emergencyPhone);
  if ((emergencyNameRaw || emergencyPhoneRaw || full) && (!emergencyName || !emergencyPhone)) {
    return { ok: false, error: "Add an emergency contact (name and phone)." };
  }

  return {
    ok: true,
    value: {
      legalName,
      dateOfBirth: dateOfBirth || null,
      phone,
      homeAddress,
      nin: nin || null,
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
