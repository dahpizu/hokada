import test from "node:test";
import assert from "node:assert/strict";
import {
  estimateRoadRoute,
  haversineKm,
  priceForDistance,
} from "../shared/pricing.js";

test("prices a standard small delivery from distance", () => {
  const price = priceForDistance(10, "Small", "Standard");
  assert.equal(price.baseFee, 800);
  assert.equal(price.distanceFee, 1500);
  assert.equal(price.packageFee, 0);
  assert.equal(price.expressFee, 0);
  assert.equal(price.total, 2300);
});

test("adds package and express fees", () => {
  const price = priceForDistance(10, "Large", "Express");
  assert.equal(price.total, 800 + 1500 + 700 + 500);
});

test("rounds distance fee to whole naira", () => {
  const price = priceForDistance(3.333, "Medium", "Standard");
  assert.equal(price.distanceFee, 500);
  assert.equal(price.distanceKm, 3.3);
});

test("rejects invalid inputs instead of producing a bad price", () => {
  assert.throws(() => priceForDistance(0, "Small", "Standard"));
  assert.throws(() => priceForDistance(Number.NaN, "Small", "Standard"));
  assert.throws(() => priceForDistance(5, "Huge", "Standard"));
  assert.throws(() => priceForDistance(5, "Small", "Overnight"));
});

test("haversine distance matches a known Lagos route", () => {
  // Ikeja to Yaba is roughly 11 km in a straight line.
  const km = haversineKm(6.6018, 3.3515, 6.5095, 3.3711);
  assert.ok(km > 9 && km < 12, `got ${km}`);
});

test("fallback estimate never prices below 1 km", () => {
  const route = estimateRoadRoute(6.5, 3.3, 6.5, 3.3);
  assert.equal(route.distanceKm, 1);
  assert.ok(route.durationMinutes > 0);
});
