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
  assert.match(addressProblem("12 Adeola Street"), /area/);
  assert.match(addressProblem("12, Ikotun"), /street name/);
  assert.deepEqual(addressParts(""), { number: false, street: false, area: false });
});

test("the area must come after the street, and Lagos alone isn't an area", () => {
  assert.match(addressProblem("1, 3 Oranfe close,"), /area/);
  assert.match(addressProblem("12 King Street, Lagos"), /area/);
  assert.match(addressProblem("12 King Street, Lagos, Nigeria"), /area/);
  assert.equal(addressProblem("1, 3 oranfe close, command lagos"), "");
  assert.equal(addressProblem("24 Kunle Akinsanya Street, Ikotun, Alimosho, Lagos"), "");
  assert.equal(addressProblem("Plot 5, Admiralty Way, Lekki"), "");
});
