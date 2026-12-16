import test from "node:test";
import assert from "node:assert/strict";
import { itemsLeftToCheck, lineLabel, markLine, nothingFound } from "../shared/errandItems.js";

const rice = { name: "Mama Gold Rice", size: "5kg", quantity: 2, unitPrice: 9500 };

test("label shows quantity, name and size", () => {
  assert.equal(lineLabel(rice), "2× Mama Gold Rice (5kg)");
  assert.equal(lineLabel({ name: "Bread", quantity: 1, size: "" }), "1× Bread");
});

test("free-text lists have nothing to check", () => {
  assert.equal(itemsLeftToCheck({ shopping_list: "bread" }), 0);
});

test("counts lines the rider has not marked", () => {
  const delivery = { errand_items: [{ ...rice, shopStatus: "found" }, rice, { ...rice, shopStatus: "not_found" }] };
  assert.equal(itemsLeftToCheck(delivery), 1);
});

test("marking found keeps the line and clears any customer choice", () => {
  const result = markLine({ ...rice, shopStatus: "not_found", customerChoice: "skip" }, "found");
  assert.equal(result.ok, true);
  assert.equal(result.line.shopStatus, "found");
  assert.equal(result.line.customerChoice, undefined);
  assert.equal(result.line.unitPrice, 9500);
});

test("a replacement must say what was bought", () => {
  assert.equal(markLine(rice, "replaced", " ").ok, false);
  const result = markLine({ ...rice, shopStatus: "not_found", customerChoice: "similar" }, "replaced", "  Royal Stallion   5kg ");
  assert.equal(result.ok, true);
  assert.equal(result.line.replacement, "Royal Stallion 5kg");
  assert.equal(result.line.customerChoice, "similar");
});

test("unknown status is rejected and null resets the line", () => {
  assert.equal(markLine(rice, "lost").ok, false);
  const reset = markLine({ ...rice, shopStatus: "replaced", replacement: "x y", customerChoice: "similar" }, null);
  assert.deepEqual(reset.line, rice);
});

test("nothingFound only when every line is marked not found", () => {
  const line = (shopStatus) => ({ name: "Coke", quantity: 1, shopStatus });
  assert.equal(nothingFound({ errand_items: [line("not_found"), line("not_found")] }), true);
  assert.equal(nothingFound({ errand_items: [line("not_found"), line("found")] }), false);
  assert.equal(nothingFound({ errand_items: [line("not_found"), line(undefined)] }), false);
  assert.equal(nothingFound({ errand_items: [line("replaced")] }), false);
  assert.equal(nothingFound({ errand_items: [] }), false);
  assert.equal(nothingFound({ shopping_list: "free text" }), false);
});
