import test from "node:test";
import assert from "node:assert/strict";
import { browserFrom, cleanPage, deviceCode, deviceFrom, isAppPage, isBot, sourceFrom, summariseVisits } from "../server/visits.js";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const INSTAGRAM = `${IPHONE_SAFARI} Instagram 350.0.0`;

test("device and browser come from the user agent", () => {
  assert.equal(deviceFrom(IPHONE_SAFARI), "iPhone");
  assert.equal(browserFrom(IPHONE_SAFARI), "Safari");
  assert.equal(deviceFrom(ANDROID_CHROME), "Android phone");
  assert.equal(browserFrom(ANDROID_CHROME), "Chrome");
  assert.equal(browserFrom(INSTAGRAM), "Instagram app");
});

test("source: link tag, in-app browser, then the linking site", () => {
  assert.equal(sourceFrom({ from: "qr" }), "QR code");
  assert.equal(sourceFrom({ userAgent: INSTAGRAM }), "Instagram");
  assert.equal(sourceFrom({ referrerHost: "www.google.com", userAgent: IPHONE_SAFARI }), "Google");
  assert.equal(sourceFrom({ referrerHost: "", userAgent: IPHONE_SAFARI }), "Direct link");
  assert.equal(sourceFrom({ referrerHost: "dahpizu.github.io" }), "Direct link");
  assert.equal(sourceFrom({ from: "<script>" , referrerHost: "t.co" }), "X (Twitter)");
});

test("pages keep only the screen, never ids or query", () => {
  assert.equal(cleanPage("/app/orders/3fd9c9f9-04aa-46c6-b72b-82b0d502506e?x=1#y"), "/app/orders/:id");
  assert.equal(cleanPage(""), "/");
});

test("summary groups visits by device and app and counts today", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const rows = [
    { app: "customer", visitor_id: "aaaaaaaa", user_id: null, created_at: "2026-12-21T11:00:00Z", source: "Google" },
    { app: "customer", visitor_id: "aaaaaaaa", user_id: null, created_at: "2026-12-21T09:00:00Z", source: "Instagram", installed: true },
    { app: "rider", visitor_id: "bbbbbbbb", user_id: "u1", created_at: "2026-12-21T10:00:00Z", source: "Direct link", installed: true },
    { app: "customer", visitor_id: "cccccccc", user_id: "u2", created_at: "2026-12-19T10:00:00Z", source: "Direct link" },
  ];
  const summary = summariseVisits(rows, { now, days: 7 });
  assert.deepEqual(summary.today, { devices: 2, customer: 1, rider: 1, signedIn: 1, notSignedIn: 1, app: 1, browser: 1 });
  assert.equal(summary.people.length, 3);
  const anon = summary.people.find((person) => !person.userId);
  assert.equal(anon.visits, 2);
  assert.equal(anon.source, "Instagram"); // where they first came from
  assert.equal(anon.installed, undefined); // latest visit was in the browser…
  assert.equal(anon.usedApp, true); // …but they've opened the app too
  assert.equal(summary.daily.length, 7);
  assert.deepEqual(summary.daily.at(-1), { day: "2026-12-21", customer: 1, rider: 1 });
});

test("visits: hokada.ng links count as direct", () => {
  assert.equal(sourceFrom({ referrerHost: "hokada.ng" }), "Direct link");
});

test("visits: each device is its own line, named by who signed in on it", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const rows = [
    { app: "customer", visitor_id: "phone111", user_id: "u1", created_at: "2026-12-21T11:00:00Z", device: "iPhone" },
    { app: "customer", visitor_id: "phone111", user_id: null, created_at: "2026-12-21T08:00:00Z", device: "iPhone" },
    { app: "customer", visitor_id: "laptop22", user_id: "u1", created_at: "2026-12-21T10:00:00Z", device: "Mac" },
  ];
  const summary = summariseVisits(rows, { now, days: 1 });
  assert.equal(summary.people.length, 2);
  assert.deepEqual(summary.people.map((device) => [device.device, device.userId, device.visits]), [
    ["iPhone", "u1", 2],
    ["Mac", "u1", 1],
  ]);
  assert.equal(summary.today.devices, 2);
});

test("visits: robots and made-up pages aren't counted", () => {
  assert.equal(isBot("Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) Chrome/131.0 Mobile Safari/537.36 (compatible; Googlebot/2.1)"), true);
  assert.equal(isBot(ANDROID_CHROME), false);
  assert.equal(isBot(IPHONE_SAFARI), false);
  assert.equal(isAppPage("customer", "/app/"), true);
  assert.equal(isAppPage("customer", "/app/orders/:id"), true);
  assert.equal(isAppPage("rider", "/rider/"), true);
  assert.equal(isAppPage("customer", "/loginphp"), false);
  assert.equal(isAppPage("customer", "/secure"), false);
  assert.equal(isAppPage("rider", "/app/"), false);
});

test("visits: a short device code recognises the same device", () => {
  assert.equal(deviceCode("3fa5c1d2-aaaa-bbbb"), "3FA5");
  assert.equal(deviceCode(""), "");
});
