import { test } from "node:test";
import assert from "node:assert/strict";
import { setRates } from "../shared/pricing.js";
import {
  canBookAhead,
  describeSchedule,
  isLateDrop,
  isNoShow,
  findSlot,
  isReleasedToRiders,
  priceParcel,
  slotAvailable,
  slotOptions,
  slotWindow,
} from "../shared/deliverySlots.js";

// 10:00 in Lagos = 09:00 UTC.
const morning = new Date("2026-12-16T09:00:00Z");
// 18:00 in Lagos.
const evening = new Date("2026-12-16T17:00:00Z");

test("Express is the full price; scheduled windows are cheaper", () => {
  const express = priceParcel(12, "Small", "Express");
  assert.equal(express.total, 800 + 1800);
  const afternoon = priceParcel(12, "Small", "Afternoon");
  const night = priceParcel(12, "Small", "Evening");
  const tomorrow = priceParcel(12, "Small", "NextDay");
  assert.ok(afternoon.total < express.total);
  assert.ok(night.total < afternoon.total);
  assert.ok(tomorrow.total < night.total);
  assert.equal(tomorrow.total % 50, 0);
  assert.equal(tomorrow.saving, express.total - tomorrow.total);
});

test("short trips never go below the minimum fee, discounts included", () => {
  assert.equal(priceParcel(0.5, "Small", "NextDay").total, 1500);
  assert.equal(priceParcel(0.5, "Small", "Express").total, 1500);
  assert.equal(priceParcel(0.5, "Small", "Express").minimumTopUp, 1500 - 875);
});

test("with today's prices (₦1,200 + ₦180/km) a short trip costs ₦1,500 and pays the rider ₦1,200", () => {
  setRates({ baseFee: 1200, pricePerKm: 180, minFee: 1500 });
  try {
    const oneKm = priceParcel(1, "Small", "Express");
    assert.equal(oneKm.total, 1500);
    assert.equal(Math.round(oneKm.total * 0.8), 1200);
    assert.equal(priceParcel(2, "Small", "Express").total, 1560);
    assert.equal(priceParcel(2, "Small", "NextDay").total >= 1500, true);
  } finally {
    setRates({});
  }
});

test("old app versions sending Standard get the Express price", () => {
  assert.equal(findSlot("Standard").id, "Express");
  assert.equal(priceParcel(3, "Medium", "Standard").total, priceParcel(3, "Medium", "Express").total);
});

test("same-day windows close before they start", () => {
  assert.equal(slotAvailable(findSlot("Afternoon"), morning), true);
  assert.equal(slotAvailable(findSlot("Evening"), morning), true);
  assert.equal(slotAvailable(findSlot("Afternoon"), evening), false);
  assert.equal(slotAvailable(findSlot("Evening"), evening), false);
  assert.equal(slotAvailable(findSlot("NextDay"), evening), true);
  assert.equal(slotOptions(4, "Small", evening).filter((slot) => slot.available).length, 2);
});

test("windows are in Lagos time", () => {
  const { start, end } = slotWindow(findSlot("NextDay"), morning);
  assert.equal(start.toISOString(), "2026-12-17T08:00:00.000Z");
  assert.equal(end.toISOString(), "2026-12-17T16:00:00.000Z");
  // 23:30 Lagos on the 16th is already the 17th... no: 22:30 UTC = 23:30 Lagos, still the 16th.
  const late = new Date("2026-12-16T22:30:00Z");
  assert.equal(slotWindow(findSlot("NextDay"), late).start.toISOString(), "2026-12-17T08:00:00.000Z");
  // 00:30 Lagos on the 17th (23:30 UTC on the 16th): tomorrow is the 18th.
  const afterMidnight = new Date("2026-12-16T23:30:00Z");
  assert.equal(slotWindow(findSlot("NextDay"), afterMidnight).start.toISOString(), "2026-12-18T08:00:00.000Z");
  assert.equal(slotWindow(findSlot("Express"), morning), null);
});

test("scheduled jobs reach riders 30 minutes before the window", () => {
  const job = { scheduled_start: "2026-12-16T11:00:00Z" };
  assert.equal(isReleasedToRiders(job, new Date("2026-12-16T10:00:00Z")), false);
  assert.equal(isReleasedToRiders(job, new Date("2026-12-16T10:31:00Z")), true);
  assert.equal(isReleasedToRiders({ scheduled_start: null }, morning), true);
});

test("describes saved schedules", () => {
  assert.equal(describeSchedule("Express", null, null), "Express");
  assert.equal(describeSchedule("Standard", null, null), "Standard");
  const text = describeSchedule("NextDay", "2026-12-17T08:00:00Z", "2026-12-17T16:00:00Z", morning);
  assert.match(text, /^Tomorrow, 9am – 5pm$/);
});

test("booking ahead: only before release; no-show after an hour; late drop within 12h", () => {
  const start = "2026-12-17T08:00:00Z"; // 9am Lagos
  const job = { scheduled_start: start, status: "booked" };
  assert.equal(canBookAhead(job, new Date("2026-12-16T13:00:00Z")), true);
  assert.equal(canBookAhead(job, new Date("2026-12-17T07:31:00Z")), false); // released at 07:30Z
  assert.equal(canBookAhead({ scheduled_start: null }), false);
  assert.equal(isNoShow(job, new Date("2026-12-17T08:59:00Z")), false);
  assert.equal(isNoShow(job, new Date("2026-12-17T09:00:00Z")), true);
  assert.equal(isNoShow({ ...job, status: "accepted" }, new Date("2026-12-17T10:00:00Z")), false);
  assert.equal(isLateDrop(job, new Date("2026-12-16T19:59:00Z")), false);
  assert.equal(isLateDrop(job, new Date("2026-12-16T20:00:00Z")), true);
});
