import { test } from "node:test";
import assert from "node:assert/strict";
import { matchAddresses } from "../src/lib/addressMatches.js";

test("past addresses that start with what's typed come first", () => {
  const list = ["5 Allen Avenue, Ikeja", "22 Adeola Street, Ikotun", "Plot 22, Admiralty Way, Lekki", "22 Adeola Street, Ikotun"];
  assert.deepEqual(matchAddresses(list, "22"), ["22 Adeola Street, Ikotun", "Plot 22, Admiralty Way, Lekki"]);
  assert.deepEqual(matchAddresses(list, "allen"), ["5 Allen Avenue, Ikeja"]);
  assert.deepEqual(matchAddresses(list, ""), []);
});
