import test from "node:test";
import assert from "node:assert/strict";
import { hasAdultItems, isAdultCategory, looksAdultName } from "../shared/adultItems.js";

test("18+ categories", () => {
  assert.equal(isAdultCategory("Beer & bitters"), true);
  assert.equal(isAdultCategory("Soft drinks & juice"), false);
  assert.equal(hasAdultItems([{ adult: true }]), true);
  assert.equal(hasAdultItems([{}]), false);
});

test("typed-in alcohol and tobacco count as 18+", () => {
  for (const name of ["Hennessy VS", "2 bottles of red wine", "Star Lager x6", "Gin", "Benson cigarettes", "big lighter", "RAW rolling papers", "Origin bitters"]) {
    assert.equal(looksAdultName(name), true, name);
  }
});

test("ordinary items are not 18+", () => {
  for (const name of ["Ginger", "Ginger tea", "Drum stick chicken", "Guinness Malta", "Amstel Malta", "Maltina", "Wine gums", "Rum raisin ice cream", "Tomato paste", "Non-alcoholic wine"]) {
    assert.equal(looksAdultName(name), false, name);
  }
});
