import { test } from "node:test";
import assert from "node:assert/strict";
import { clockText, storeStatus, timeToMinutes } from "../shared/storeHours.js";

// Lagos is UTC+1: 23:00 UTC is midnight in Lagos.
const lagos = (hh, mm = 0) => new Date(Date.UTC(2026, 11, 22, (hh - 1 + 24) % 24, mm));
const shop = { opens_at: "08:00:00", closes_at: "21:00:00", open_24h: false };

test("times read and print the Nigerian way", () => {
  assert.equal(timeToMinutes("08:30"), 510);
  assert.equal(timeToMinutes("25:00"), null);
  assert.equal(clockText("08:00:00"), "8am");
  assert.equal(clockText("21:30"), "9:30pm");
  assert.equal(clockText("00:00"), "midnight");
  assert.equal(clockText("12:00"), "noon");
});

test("a day store is open in the day and closed at midnight", () => {
  assert.equal(storeStatus(shop, lagos(10)).open, true);
  assert.equal(storeStatus(shop, lagos(0)).open, false);
  assert.equal(storeStatus(shop, lagos(0)).label, "Closed · opens 8am");
  assert.equal(storeStatus(shop, lagos(7, 59)).open, false);
  assert.equal(storeStatus(shop, lagos(8)).open, true);
});

test("orders stop 45 minutes before closing, with a warning the hour before", () => {
  const soon = storeStatus(shop, lagos(19, 30));
  assert.equal(soon.open, true);
  assert.equal(soon.closingSoon, true);
  assert.equal(soon.label, "Last orders 8:15pm");
  assert.equal(storeStatus(shop, lagos(20, 14)).open, true);
  assert.equal(storeStatus(shop, lagos(20, 15)).open, false);
});

test("24-hour stores are always open; hours past midnight work", () => {
  assert.equal(storeStatus({ ...shop, open_24h: true }, lagos(0)).open, true);
  const late = { opens_at: "10:00", closes_at: "02:00", open_24h: false };
  assert.equal(storeStatus(late, lagos(0)).open, true);
  assert.equal(storeStatus(late, lagos(1, 30)).open, false);
  assert.equal(storeStatus(late, lagos(9)).open, false);
});
