import test from "node:test";
import assert from "node:assert/strict";
import { maskNin, normalizeNigerianPhone, parseKyc } from "../shared/riderKyc.js";

const NOW = Date.parse("2026-12-15T12:00:00Z");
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
  const result = parseKyc(valid, NOW);
  assert.equal(result.ok, true);
  assert.equal(result.value.legalName, "Tunde Bakare");
  assert.equal(result.value.phone, "08031234567");
  assert.equal(result.value.nin, "12345678901");
  assert.equal(result.value.plateNumber, "LSR 123 AB");
  assert.equal(result.value.licenceNumber, null);
});

test("riders must be 18 or older", () => {
  assert.equal(parseKyc({ ...valid, dateOfBirth: "2010-01-01" }, NOW).ok, false);
  assert.equal(parseKyc({ ...valid, dateOfBirth: "2008-12-15" }, NOW).ok, true);
  assert.equal(parseKyc({ ...valid, dateOfBirth: "2008-12-16" }, NOW).ok, false);
});

test("NIN must be 11 digits and the ID type must be known", () => {
  assert.equal(parseKyc({ ...valid, nin: "12345" }, NOW).ok, false);
  assert.equal(parseKyc({ ...valid, idType: "school_id" }, NOW).ok, false);
});

test("a guarantor is required and can't share the rider's phone", () => {
  assert.equal(parseKyc({ ...valid, guarantorName: "" }, NOW).ok, false);
  assert.equal(parseKyc({ ...valid, guarantorPhone: "08031234567" }, NOW).ok, false);
});

test("full name needs at least two names", () => {
  assert.equal(parseKyc({ ...valid, legalName: "Tunde" }, NOW).ok, false);
});

test("phone numbers and NIN masking", () => {
  assert.equal(normalizeNigerianPhone("0906 318 2559"), "09063182559");
  assert.equal(normalizeNigerianPhone("12345"), null);
  assert.equal(maskNin("12345678901"), "•••••••8901");
});
