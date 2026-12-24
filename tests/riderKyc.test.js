import test from "node:test";
import assert from "node:assert/strict";
import { isFullKyc, maskNin, missingFullCheck, normalizeNigerianPhone, parseKyc } from "../shared/riderKyc.js";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const OPTS = { now: NOW };
const valid = {
  legalName: "Tunde  Bakare",
  dateOfBirth: "1998-04-20",
  phone: "+234 803 123 4567",
  homeAddress: "12 Allen Avenue, Ikeja, Lagos",
  nin: "123 4567 8901",
  idType: "nin_slip",
  guarantorName: "Mrs Bola Bakare",
  guarantorPhone: "08099998888",
  guarantorRelationship: "Mother",
  guarantorAddress: "4 Opebi Road, Ikeja, Lagos",
  emergencyName: "Kemi Bakare",
  emergencyPhone: "07011112222",
  plateNumber: "lsr 123 ab",
};

test("a complete form is accepted and cleaned", () => {
  const result = parseKyc(valid, OPTS);
  assert.equal(result.ok, true);
  assert.equal(result.value.legalName, "Tunde Bakare");
  assert.equal(result.value.phone, "08031234567");
  assert.equal(result.value.nin, "12345678901");
  assert.equal(result.value.plateNumber, "LSR 123 AB");
  assert.equal(result.value.licenceNumber, null);
});

test("riders must be 18 or older", () => {
  assert.equal(parseKyc({ ...valid, dateOfBirth: "2010-01-01" }, OPTS).ok, false);
  assert.equal(parseKyc({ ...valid, dateOfBirth: "2008-12-15" }, OPTS).ok, true);
  assert.equal(parseKyc({ ...valid, dateOfBirth: "2008-12-16" }, OPTS).ok, false);
});

test("NIN must be 11 digits and the ID type must be known", () => {
  assert.equal(parseKyc({ ...valid, nin: "12345" }, OPTS).ok, false);
  assert.equal(parseKyc({ ...valid, idType: "school_id" }, OPTS).ok, false);
});

test("no guarantor is asked for (removed 24 Dec 2026), and none is kept", () => {
  const result = parseKyc({ ...valid, guarantorName: "", guarantorPhone: "", guarantorRelationship: "", guarantorAddress: "" }, OPTS);
  assert.equal(result.ok, true);
  assert.equal(result.value.guarantorName, null);
  assert.equal(result.value.guarantorAddress, null);
});

test("full name needs at least two names", () => {
  assert.equal(parseKyc({ ...valid, legalName: "Tunde" }, OPTS).ok, false);
});

test("phone numbers and NIN masking", () => {
  assert.equal(normalizeNigerianPhone("0906 318 2559"), "09063182559");
  assert.equal(normalizeNigerianPhone("12345"), null);
  assert.equal(maskNin("12345678901"), "•••••••8901");
});

const basic = {
  legalName: "Tunde Bakare",
  dateOfBirth: "1998-04-20",
  phone: "08031234567",
  homeAddress: "12 Allen Avenue, Ikeja, Lagos",
  guarantorName: "Bola Bakare",
  guarantorPhone: "08099998888",
  plateNumber: "LSR 123 AB",
};
const BASIC = { full: false, vehicleType: "motorcycle", now: NOW };

test("basic check: NIN, ID and emergency contact can come later, but date of birth can't", () => {
  const result = parseKyc(basic, BASIC);
  assert.equal(result.ok, true);
  assert.equal(result.value.nin, null);
  assert.equal(result.value.dateOfBirth, "1998-04-20");
  assert.equal(parseKyc({ ...basic, dateOfBirth: "" }, BASIC).ok, false);
  assert.equal(result.value.idType, null);
  assert.equal(parseKyc(basic, { ...BASIC, full: true }).ok, false);
});

test("basic check still validates optional fields that are filled in", () => {
  assert.equal(parseKyc({ ...basic, nin: "123" }, BASIC).ok, false);
  assert.equal(parseKyc({ ...basic, dateOfBirth: "2012-01-01" }, BASIC).ok, false);
  assert.equal(parseKyc({ ...basic, emergencyName: "Kemi Bakare" }, BASIC).ok, false);
  assert.equal(parseKyc({ ...basic, nin: "12345678901", idType: "nin_slip" }, BASIC).ok, true);
});

test("only motorcycles need a plate number", () => {
  assert.equal(parseKyc({ ...basic, plateNumber: "" }, BASIC).ok, false);
  for (const vehicleType of ["scooter", "ladies_bike", "bicycle"]) {
    assert.equal(parseKyc({ ...basic, plateNumber: "" }, { ...BASIC, vehicleType }).ok, true);
  }
});

test("a saved check is full only with NIN, ID photo, birth date and emergency contact", () => {
  const row = {
    nin: "12345678901",
    id_type: "nin_slip",
    id_front_path: "x/id_front-y.jpg",
    date_of_birth: "1998-04-20",
    guarantor_relationship: "Mother",
    guarantor_address: "4 Opebi Road, Ikeja",
    emergency_name: "Kemi",
    emergency_phone: "07011112222",
  };
  assert.equal(isFullKyc(row), true);
  assert.equal(isFullKyc({ ...row, id_front_path: null }), false);
  assert.deepEqual(missingFullCheck({ ...row, nin: null, id_front_path: null }), ["NIN", "ID photo"]);
  assert.equal(isFullKyc(null), false);
});
