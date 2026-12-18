import test from "node:test";
import assert from "node:assert/strict";
import { MAX_TRIP_JOBS, planRoute, routeMapsUrl, tripBlockReason } from "../shared/trips.js";

const start = "2026-12-19T08:00:00.000Z";
function job(id, overrides = {}) {
  return {
    id,
    status: "accepted",
    delivery_kind: "parcel",
    delivery_type: "NextDay",
    scheduled_start: start,
    pickup_lat: 6.6,
    pickup_lng: 3.35,
    dropoff_lat: 6.62,
    dropoff_lng: 3.36,
    ...overrides,
  };
}

test("only nearby scheduled jobs in the same window join a trip", () => {
  assert.equal(tripBlockReason([], job("a", { scheduled_start: null })), null);
  assert.equal(tripBlockReason([job("a")], job("b")), null);
  assert.match(tripBlockReason([job("a", { scheduled_start: null })], job("b")), /current delivery/);
  assert.match(tripBlockReason([job("a")], job("b", { delivery_kind: "errand" })), /scheduled/);
  assert.match(tripBlockReason([job("a")], job("b", { delivery_type: "Evening" })), /same time window/);
  assert.match(tripBlockReason([job("a")], job("b", { pickup_lat: 7.4, dropoff_lat: 7.45 })), /too far/);
  const full = Array.from({ length: MAX_TRIP_JOBS }, (_, i) => job(`t${i}`));
  assert.match(tripBlockReason(full, job("b")), /full/);
  assert.equal(tripBlockReason([job("a", { status: "delivered" })], job("b", { scheduled_start: null })), null);
});

test("the route picks up before dropping off and goes to the nearest stop", () => {
  const trip = [
    job("a", { pickup_lat: 6.6, pickup_lng: 3.35, dropoff_lat: 6.7, dropoff_lng: 3.35 }),
    job("b", { pickup_lat: 6.61, pickup_lng: 3.35, dropoff_lat: 6.62, dropoff_lng: 3.35 }),
    job("c", { status: "going_to_dropoff", dropoff_lat: 6.605, dropoff_lng: 3.35 }),
  ];
  const route = planRoute(trip, { lat: 6.599, lng: 3.35 });
  assert.deepEqual(
    route.map((stop) => `${stop.kind}:${stop.deliveryId}`),
    ["pickup:a", "dropoff:c", "pickup:b", "dropoff:b", "dropoff:a"]
  );
  const url = routeMapsUrl(route);
  assert.match(url, /destination=6\.7%2C3\.35/);
  assert.match(url, /waypoints=/);
});
