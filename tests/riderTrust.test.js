import { test } from "node:test";
import assert from "node:assert/strict";
import { riderLevel } from "../shared/riderTrust.js";

test("new riders start small and grow with jobs and ratings", () => {
  assert.equal(riderLevel({ completed: 0 }).level, "starter");
  assert.equal(riderLevel({ completed: 0 }).limit, 30000);
  assert.equal(riderLevel({ completed: 5 }).level, "trusted");
  assert.equal(riderLevel({ completed: 25, rating: 4.8, ratingCount: 6 }).level, "top");
  assert.equal(riderLevel({ completed: 25, rating: 4.5, ratingCount: 6 }).level, "trusted");
});

test("poor ratings bring a rider back to Starter", () => {
  assert.equal(riderLevel({ completed: 30, rating: 3.5, ratingCount: 10 }).level, "starter");
});

test("HOKADA can set the level by hand", () => {
  const set = riderLevel({ completed: 0, override: "top" });
  assert.equal(set.level, "top");
  assert.equal(set.setByHokada, true);
  assert.equal(riderLevel({ completed: 0, override: "nonsense" }).level, "starter");
});

test("pets cost extra, go Express only and need a bigger vehicle", async () => {
  const { priceParcel, slotOptions } = await import("../shared/deliverySlots.js");
  const { vehicleCanTake } = await import("../shared/vehicles.js");
  const plain = priceParcel(10, "Small", "Express").total;
  assert.equal(priceParcel(10, "Small pet", "Express").total, plain + 10000);
  assert.equal(priceParcel(10, "Medium pet", "Express").total, plain + 15000);
  const slots = slotOptions(10, "Small pet");
  assert.ok(slots.filter((slot) => slot.available).every((slot) => slot.id === "Express"));
  assert.equal(vehicleCanTake("bicycle", 3, "Small pet"), false);
  assert.equal(vehicleCanTake("scooter", 3, "Medium pet"), false);
  assert.equal(vehicleCanTake("motorcycle", 30, "Medium pet"), true);
});

test("HOKADA can change prices and the pet rider share", async () => {
  const pricing = await import("../shared/pricing.js");
  const { priceParcel } = await import("../shared/deliverySlots.js");
  const before = priceParcel(10, "Small", "Express").total;
  pricing.setRates({ ...pricing.DEFAULT_RATES, baseFee: pricing.DEFAULT_RATES.baseFee + 100, petRiderPercent: 55 });
  assert.equal(priceParcel(10, "Small", "Express").total, before + 100);
  assert.equal(pricing.riderShareFor("Small pet"), 0.55);
  assert.equal(pricing.riderShareFor("Small"), 0.8);
  assert.match(pricing.cleanRates({ ...pricing.DEFAULT_RATES, riderPercent: 120 }).error, /share/);
  pricing.setRates(pricing.DEFAULT_RATES);
  assert.equal(priceParcel(10, "Small", "Express").total, before);
});
