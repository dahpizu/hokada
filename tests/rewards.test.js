import test from "node:test";
import assert from "node:assert/strict";
import { capDiscount, cleanCode, isTipReference } from "../server/rewards.js";

test("codes are tidied: capitals, letters and numbers only", () => {
  assert.equal(cleanCode(" friends-500 "), "FRIENDS500");
  assert.equal(cleanCode(null), "");
  assert.equal(cleanCode("a".repeat(30)).length, 20);
});

test("a discount never takes more than the fees and always leaves ₦100 to pay", () => {
  assert.equal(capDiscount(50000, 200000), 50000); // ₦500 off a ₦2,000 fee
  assert.equal(capDiscount(500000, 200000), 190000); // capped: ₦100 left
  assert.equal(capDiscount(50000, 5000), 0); // fee too small
});

test("tip payments have their own reference", () => {
  assert.equal(isTipReference("hokada_tip_123"), true);
  assert.equal(isTipReference("hokada_123"), false);
  assert.equal(isTipReference(undefined), false);
});

test("phoneKey matches the same number written different ways", async () => {
  const { phoneKey } = await import("../server/rewards.js");
  assert.equal(phoneKey("08031234567"), phoneKey("+234 803 123 4567"));
  assert.equal(phoneKey("2348031234567"), "8031234567");
  assert.equal(phoneKey(""), "");
  assert.equal(phoneKey("123"), "");
});
