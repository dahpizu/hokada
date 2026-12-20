// Shopping from more than one supermarket in one order.
//
// delivery.errand_stops (null for a one-shop order) lists the shops in the
// order the rider visits them:
//   [{ supermarketId, name, address, lat, lng, receiptPath?, spent?, skipped? }]
// Each line of errand_items has `stop`: the index of the shop it comes from.
// A shop is done once its receipt is in (or the rider found nothing there).
// One-shop orders have no stops and every line belongs to shop 0.

export const MAX_ERRAND_STOPS = 2;

export function errandStops(delivery) {
  const stops = delivery?.errand_stops ?? delivery?.errandStops;
  return Array.isArray(stops) && stops.length > 1 ? stops : null;
}

export function lineStop(line) {
  return Number.isInteger(line?.stop) ? line.stop : 0;
}

export function stopDone(stop) {
  return Boolean(stop?.receiptPath || stop?.skipped);
}

// The shop the rider is at (or heading to) now: the first one not done.
// Returns the number of shops when all are done.
export function currentStopIndex(delivery) {
  const stops = errandStops(delivery);
  if (!stops) return 0;
  const index = stops.findIndex((stop) => !stopDone(stop));
  return index === -1 ? stops.length : index;
}

// [{ line, index }] for one shop; index is the line's place in errand_items.
export function linesAtStop(delivery, stopIndex) {
  const items = delivery?.errand_items ?? delivery?.errandItems;
  if (!Array.isArray(items)) return [];
  return items.map((line, index) => ({ line, index })).filter(({ line }) => lineStop(line) === stopIndex);
}

const CHECKED = ["found", "not_found", "replaced"];

export function linesLeftAtStop(delivery, stopIndex) {
  return linesAtStop(delivery, stopIndex).filter(({ line }) => !CHECKED.includes(line?.shopStatus)).length;
}

// Every line at this shop was marked "not found".
export function nothingFoundAtStop(delivery, stopIndex) {
  const lines = linesAtStop(delivery, stopIndex);
  return lines.length > 0 && lines.every(({ line }) => line?.shopStatus === "not_found");
}

// What the rider has spent so far across the shops already done.
export function spentAtStops(delivery) {
  return (errandStops(delivery) || []).reduce((sum, stop) => sum + (Number(stop?.spent) || 0), 0);
}

function straightKm(aLat, aLng, bLat, bLng) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Visit the shop farthest from home first, so the rider ends near the customer.
// Returns the positions of `shops` in visiting order.
export function visitOrder(shops, dropoffLat, dropoffLng) {
  return shops
    .map((shop, position) => ({ position, km: straightKm(shop.lat, shop.lng, dropoffLat, dropoffLng) }))
    .sort((a, b) => b.km - a.km || a.position - b.position)
    .map(({ position }) => position);
}

// Where the rider picks up: both shops for a two-shop order.
export function pickupLabel(delivery) {
  const stops = errandStops(delivery);
  if (stops) return stops.map((stop, index) => `Shop ${index + 1}: ${stop.name}`).join(" → ");
  return delivery?.pickup_address || "Pickup location";
}

export function directionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=driving`;
}
