import { test } from "node:test";
import assert from "node:assert/strict";
import { priceErrand, EXTRA_STOP_FEE } from "../shared/pricing.js";
import {
  currentStopIndex,
  errandStops,
  linesAtStop,
  linesLeftAtStop,
  nothingFoundAtStop,
  spentAtStops,
  visitOrder,
} from "../shared/errandStops.js";

test("an extra supermarket adds its fee to the errand price", () => {
  const one = priceErrand(8, "Medium", "Standard");
  const two = priceErrand(8, "Medium", "Standard", 1);
  assert.equal(one.extraStopFee, 0);
  assert.equal(two.extraStopFee, EXTRA_STOP_FEE);
  assert.equal(two.total - one.total, EXTRA_STOP_FEE);
});

test("one-shop orders have no stops and everything is shop 0", () => {
  const delivery = { errand_items: [{ name: "Rice" }, { name: "Oil", shopStatus: "found" }] };
  assert.equal(errandStops(delivery), null);
  assert.equal(currentStopIndex(delivery), 0);
  assert.equal(linesLeftAtStop(delivery, 0), 1);
});

test("two shops: the rider works through them in order", () => {
  const delivery = {
    errand_stops: [{ name: "Shoprite" }, { name: "Spar" }],
    errand_items: [
      { name: "Rice", stop: 0, shopStatus: "found" },
      { name: "Oil", stop: 0, shopStatus: "not_found" },
      { name: "Milk", stop: 1 },
    ],
  };
  assert.equal(currentStopIndex(delivery), 0);
  assert.equal(linesLeftAtStop(delivery, 0), 0);
  assert.deepEqual(linesAtStop(delivery, 1).map(({ index }) => index), [2]);
  assert.equal(nothingFoundAtStop(delivery, 0), false);

  delivery.errand_stops[0] = { name: "Shoprite", receiptPath: "x/1.jpg", spent: 4000 };
  assert.equal(currentStopIndex(delivery), 1);
  assert.equal(spentAtStops(delivery), 4000);

  delivery.errand_stops[1] = { name: "Spar", skipped: true, spent: 0 };
  assert.equal(currentStopIndex(delivery), 2);
});

test("nothing found at a shop only when every line there is missing", () => {
  const delivery = {
    errand_stops: [{}, {}],
    errand_items: [
      { stop: 0, shopStatus: "not_found" },
      { stop: 1, shopStatus: "found" },
    ],
  };
  assert.equal(nothingFoundAtStop(delivery, 0), true);
  assert.equal(nothingFoundAtStop(delivery, 1), false);
});

test("the shop farther from home is visited first", () => {
  const home = { lat: 6.43, lng: 3.42 };
  const near = { lat: 6.44, lng: 3.43 };
  const far = { lat: 6.6, lng: 3.35 };
  assert.deepEqual(visitOrder([near, far], home.lat, home.lng), [1, 0]);
  assert.deepEqual(visitOrder([far, near], home.lat, home.lng), [0, 1]);
});
