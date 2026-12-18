// Combining scheduled deliveries into one trip.
// A rider can carry several scheduled parcel deliveries from the same time
// window at once. Express parcels and shopping errands stay one at a time.
import { haversineKm } from "./pricing.js";

export const MAX_TRIP_JOBS = 3;
// A job joins a trip only if its pickup or drop-off is this close to a stop
// already on the trip.
export const TRIP_NEAR_KM = 6;

// Statuses before the rider has the package in hand.
const BEFORE_PICKUP = ["accepted", "in_transit", "arrived"];
const FINISHED = ["delivered", "cancelled"];

export function isTripJob(delivery) {
  return Boolean(delivery?.scheduled_start) && delivery.delivery_kind !== "errand";
}

function sameWindow(a, b) {
  return (
    a.delivery_type === b.delivery_type &&
    Date.parse(a.scheduled_start) === Date.parse(b.scheduled_start)
  );
}

function point(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  return lat != null && lng != null && Number.isFinite(la) && Number.isFinite(ln) ? { lat: la, lng: ln } : null;
}

function stopsOf(delivery) {
  return [point(delivery.pickup_lat, delivery.pickup_lng), point(delivery.dropoff_lat, delivery.dropoff_lng)].filter(Boolean);
}

// Closest distance (km) between any stop of the job and any stop on the trip.
export function distanceToTrip(trip, job) {
  let best = Infinity;
  for (const a of stopsOf(job)) {
    for (const delivery of trip) {
      for (const b of stopsOf(delivery)) best = Math.min(best, haversineKm(a.lat, a.lng, b.lat, b.lng));
    }
  }
  return best;
}

// Why the job can't join the rider's current trip, or null if it can.
// `trip` is the rider's active deliveries (may be empty).
export function tripBlockReason(trip, job) {
  const active = (trip || []).filter((d) => !FINISHED.includes(d.status));
  if (active.length === 0) return null;
  if (!active.every(isTripJob)) return "Finish your current delivery first.";
  if (!isTripJob(job)) return "Finish your trip first. Only scheduled deliveries can be combined.";
  if (active.length >= MAX_TRIP_JOBS) return `Your trip is full (${MAX_TRIP_JOBS} deliveries at a time).`;
  if (!active.every((d) => sameWindow(d, job))) return "Only deliveries in the same time window can share a trip.";
  if (distanceToTrip(active, job) > TRIP_NEAR_KM) return "This delivery is too far from your trip.";
  return null;
}

// Suggested order of stops: always go to the nearest next stop, and never
// drop a package off before picking it up.
export function planRoute(trip, start = null) {
  const pending = [];
  for (const delivery of trip || []) {
    if (FINISHED.includes(delivery.status)) continue;
    const needsPickup = BEFORE_PICKUP.includes(delivery.status);
    if (needsPickup) {
      pending.push({ deliveryId: delivery.id, kind: "pickup", address: delivery.pickup_address, ...point(delivery.pickup_lat, delivery.pickup_lng) });
    }
    pending.push({
      deliveryId: delivery.id,
      kind: "dropoff",
      address: delivery.dropoff_address,
      ...point(delivery.dropoff_lat, delivery.dropoff_lng),
      waitsFor: needsPickup ? delivery.id : null,
    });
  }

  const route = [];
  const picked = new Set();
  // Without the rider's position, start from the first pickup.
  const firstPickup = pending.find((stop) => stop.kind === "pickup" && Number.isFinite(stop.lat));
  let here = start && Number.isFinite(start.lat) && Number.isFinite(start.lng) ? start : firstPickup || null;
  while (pending.length) {
    const ready = pending.filter((stop) => !stop.waitsFor || picked.has(stop.waitsFor));
    let next = ready[0];
    if (here) {
      let best = Infinity;
      for (const stop of ready) {
        const km = Number.isFinite(stop.lat) ? haversineKm(here.lat, here.lng, stop.lat, stop.lng) : Infinity;
        if (km < best) {
          best = km;
          next = stop;
        }
      }
    }
    pending.splice(pending.indexOf(next), 1);
    if (next.kind === "pickup") picked.add(next.deliveryId);
    const { waitsFor: _waitsFor, ...stop } = next;
    route.push(stop);
    if (Number.isFinite(next.lat)) here = { lat: next.lat, lng: next.lng };
  }
  return route;
}

// A Google Maps link that drives the whole route in order.
export function routeMapsUrl(route) {
  const stops = route.filter((stop) => Number.isFinite(stop.lat));
  if (!stops.length) return null;
  const coord = (stop) => `${stop.lat},${stop.lng}`;
  const destination = stops[stops.length - 1];
  const waypoints = stops.slice(0, -1).map(coord).join("|");
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(coord(destination))}${
    waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : ""
  }`;
}
