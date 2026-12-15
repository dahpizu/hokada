import test from "node:test";
import assert from "node:assert/strict";
import { canRateDelivery, parseRating, tagsForStars } from "../shared/ratings.js";

test("stars must be a whole number from 1 to 5", () => {
  for (const stars of [0, 6, 2.5, "x", null]) assert.equal(parseRating({ stars }).ok, false);
  assert.equal(parseRating({ stars: "4" }).value.stars, 4);
});

test("only tags that match the stars are kept, without duplicates", () => {
  const good = parseRating({ stars: 5, tags: ["On time", "Late", "On time", 7] });
  assert.deepEqual(good.value.tags, ["On time"]);
  const bad = parseRating({ stars: 2, tags: ["Friendly", "Rude"] });
  assert.deepEqual(bad.value.tags, ["Rude"]);
});

test("comments are trimmed, optional and limited", () => {
  assert.equal(parseRating({ stars: 5, comment: "   " }).value.comment, null);
  assert.equal(parseRating({ stars: 5, comment: "  Very   fast " }).value.comment, "Very fast");
  assert.equal(parseRating({ stars: 5, comment: "x".repeat(301) }).ok, false);
});

test("praise tags for 4-5 stars, problem tags for 1-3", () => {
  assert.ok(tagsForStars(4).includes("Friendly"));
  assert.ok(tagsForStars(3).includes("Late"));
});

test("only delivered orders with a rider, within 14 days, can be rated", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const delivered = { status: "delivered", rider_id: "r", paid_at: "2026-12-10T12:00:00Z" };
  assert.equal(canRateDelivery(delivered, now), true);
  assert.equal(canRateDelivery({ ...delivered, paid_at: "2026-11-20T12:00:00Z" }, now), false);
  assert.equal(canRateDelivery({ ...delivered, status: "going_to_dropoff" }, now), false);
  assert.equal(canRateDelivery({ ...delivered, rider_id: null }, now), false);
});
