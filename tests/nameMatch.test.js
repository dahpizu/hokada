import test from "node:test";
import assert from "node:assert/strict";
import { accountNameMatches } from "../shared/nameMatch.js";

test("the account name can be in any order, in capitals, with a middle name", () => {
  assert.equal(accountNameMatches("BELLO ADE JOHN", "Ade Bello"), true);
  assert.equal(accountNameMatches("Ade Bello", "Ade Bello"), true);
  assert.equal(accountNameMatches("bello, ade", "Ade Bello"), true);
  assert.equal(accountNameMatches("Mr Adé Bello", "Ade Bello"), true);
});

test("someone else's account is refused", () => {
  assert.equal(accountNameMatches("Chinedu Okafor", "Ade Bello"), false);
  assert.equal(accountNameMatches("Tunde Bello", "Ade Bello"), false); // only the surname matches
  assert.equal(accountNameMatches("Ade Ventures Ltd", "Ade Bello"), false);
  assert.equal(accountNameMatches("", "Ade Bello"), false);
});

test("any of the person's known names can match", () => {
  assert.equal(accountNameMatches("BELLO ADEWALE", ["Ade Bello", "Adewale Bello"]), true);
  assert.equal(accountNameMatches("Imo Okon", ""), false);
});

test("both the first name and the surname must match", () => {
  assert.equal(accountNameMatches("Imo Okon", "Imo"), false); // HOKADA has only one name
  assert.equal(accountNameMatches("ADE JOHN", "Ade John Bello"), false); // surname missing
  assert.equal(accountNameMatches("BELLO JOHN", "Ade John Bello"), false); // first name missing
  assert.equal(accountNameMatches("BELLO ADE", "Ade John Bello"), true); // middle name optional
  assert.equal(accountNameMatches("OLADAPO HAMZAT", "Hamzat Oladapo"), true);
});
