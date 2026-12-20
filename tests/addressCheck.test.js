import { test } from "node:test";
import assert from "node:assert/strict";
import { addressParts, addressProblem } from "../shared/addressCheck.js";

test("complete addresses pass", () => {
  for (const text of [
    "12 Adeola Street, Ikotun",
    "No 5, Allen Avenue, Ikeja",
    "Plot 3B Admiralty Way, Lekki Phase 1, Lagos",
    "14a Ogunlana Drive, Surulere, Lagos",
    "Flat 2, Block C, Jakande Estate, Isolo",
  ]) {
    assert.equal(addressProblem(text), "", text);
  }
});

test("missing parts are named", () => {
  assert.match(addressProblem("Adeola Street, Ikotun"), /house number/);
  assert.match(addressProblem("12 Adeola Street"), /area or city/);
  assert.match(addressProblem("12, Ikotun"), /street name/);
  assert.deepEqual(addressParts(""), { number: false, street: false, area: false });
});
