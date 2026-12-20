import { test } from "node:test";
import assert from "node:assert/strict";
import { biggerSize, suggestedShoppingSize, unitKg } from "../shared/shoppingSize.js";

test("shopping size follows the list", () => {
  assert.equal(suggestedShoppingSize([{ name: "Indomie", size: "70g", quantity: 5 }]), "Small");
  assert.equal(suggestedShoppingSize([{ name: "Indomie", size: "70g", quantity: 12 }]), "Medium");
  assert.equal(suggestedShoppingSize([{ name: "Indomie", size: "70g", quantity: 30 }]), "Large");
  assert.equal(suggestedShoppingSize([{ name: "Mama Gold Rice", size: "10kg", quantity: 1 }]), "Large");
  assert.equal(suggestedShoppingSize([{ name: "Crate of eggs", size: "", quantity: 1 }]), "Large");
  assert.equal(suggestedShoppingSize([{ name: "Semovita", size: "2kg", quantity: 4 }]), "Medium");
  assert.equal(suggestedShoppingSize([]), "Small");
});

test("weights are read from sizes", () => {
  assert.equal(unitKg({ size: "5kg" }), 5);
  assert.equal(unitKg({ size: "750ml" }), 0.75);
  assert.equal(unitKg({ size: "50cl" }), 0.5);
  assert.equal(unitKg({ name: "Groundnut oil 1.5 L" }), 1.5);
  assert.equal(unitKg({ name: "Bread" }), 0);
});

test("customers can pick bigger, never smaller", () => {
  assert.equal(biggerSize("Small", "Medium"), "Medium");
  assert.equal(biggerSize("Large", "Small"), "Large");
  assert.equal(biggerSize(undefined, "Small"), "Small");
});

test("bag money follows the shopping size", async () => {
  const { bagMoney } = await import("../shared/shoppingSize.js");
  assert.deepEqual(bagMoney("Small", 500), { bags: 2, amount: 1000 });
  assert.deepEqual(bagMoney("Medium", 500), { bags: 4, amount: 2000 });
  assert.deepEqual(bagMoney("Large", 600), { bags: 7, amount: 4200 });
  assert.deepEqual(bagMoney("Small", 0), { bags: 2, amount: 0 });
});
