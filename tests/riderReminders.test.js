import test from "node:test";
import assert from "node:assert/strict";
import { isLagosDaytime, riderReminderDue, sentCount } from "../server/emails.js";

const HOUR = 3600 * 1000;
const signedUpAt = "2026-12-20T10:00:00Z";
const start = Date.parse(signedUpAt);

test("first reminder waits 12 hours after sign-up", () => {
  assert.equal(riderReminderDue({ signedUpAt, sentSoFar: 0, now: start + 11 * HOUR }), false);
  assert.equal(riderReminderDue({ signedUpAt, sentSoFar: 0, now: start + 12 * HOUR }), true);
});

test("later reminders come every 24 hours, 3 at most", () => {
  const lastSentAt = new Date(start + 12 * HOUR).toISOString();
  assert.equal(riderReminderDue({ signedUpAt, lastSentAt, sentSoFar: 1, now: start + 35 * HOUR }), false);
  assert.equal(riderReminderDue({ signedUpAt, lastSentAt, sentSoFar: 1, now: start + 36 * HOUR }), true);
  assert.equal(riderReminderDue({ signedUpAt, lastSentAt, sentSoFar: 3, now: start + 100 * HOUR }), false);
});

test("a reminder sent by hand counts and resets the 24 hours", () => {
  const lastSentAt = new Date(start + HOUR).toISOString();
  assert.equal(riderReminderDue({ signedUpAt, lastSentAt, sentSoFar: 1, now: start + 12 * HOUR }), false);
  assert.equal(riderReminderDue({ signedUpAt, lastSentAt, sentSoFar: 1, now: start + 25 * HOUR }), true);
});

test("sentCount reads the count, or one for an older date-only send", () => {
  assert.equal(sentCount({}, "rider_reminder"), 0);
  assert.equal(sentCount({ emails: { rider_reminder: "2026-12-20T10:00:00Z" } }, "rider_reminder"), 1);
  assert.equal(sentCount({ emails: { rider_reminder: "x", rider_reminder_count: 2 } }, "rider_reminder"), 2);
});

test("only sends in Lagos daytime (8am to 8pm)", () => {
  assert.equal(isLagosDaytime(Date.parse("2026-12-20T07:00:00Z")), true); // 8am Lagos
  assert.equal(isLagosDaytime(Date.parse("2026-12-20T19:00:00Z")), false); // 8pm Lagos
  assert.equal(isLagosDaytime(Date.parse("2026-12-20T02:00:00Z")), false); // 3am Lagos
});
