// Delivery time options for parcels (not shopping errands).
// Express goes now at the full price. Scheduled windows are cheaper because
// riders can group several deliveries into one trip.
import { BASE_FEE, MIN_DELIVERY_FEE, PACKAGE_FEES, PARCEL_PACKAGE_TYPES, PET_FEES, PRICE_PER_KM, isPet, shortTripTopUp } from "./pricing.js";

// Lagos is UTC+1 all year (no daylight saving).
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
// Scheduled jobs reach riders this long before their window opens.
export const RELEASE_BEFORE_MS = 30 * 60 * 1000;

export const DELIVERY_SLOTS = Object.freeze([
  {
    id: "Express",
    label: "Express",
    hint: "Pickup now, straight to drop-off",
    discount: 0,
  },
  {
    id: "Afternoon",
    label: "This afternoon",
    hint: "Today, 12pm – 4pm",
    discount: 0.15,
    dayOffset: 0,
    startHour: 12,
    endHour: 16,
    orderBeforeHour: 11.5,
  },
  {
    id: "Evening",
    label: "Tonight",
    hint: "Today, 6pm – 9pm",
    discount: 0.2,
    dayOffset: 0,
    startHour: 18,
    endHour: 21,
    orderBeforeHour: 17,
  },
  {
    id: "NextDay",
    label: "Tomorrow",
    hint: "Tomorrow, 9am – 5pm",
    discount: 0.3,
    dayOffset: 1,
    startHour: 9,
    endHour: 17,
  },
]);

export const PARCEL_SLOT_IDS = DELIVERY_SLOTS.map((slot) => slot.id);
// Older app versions send these; both mean "now, full price".
const LEGACY_NOW = ["Standard"];

export function findSlot(id) {
  if (LEGACY_NOW.includes(id)) return DELIVERY_SLOTS[0];
  return DELIVERY_SLOTS.find((slot) => slot.id === id) || null;
}

function lagosHour(now) {
  const lagos = new Date(now.getTime() + LAGOS_OFFSET_MS);
  return lagos.getUTCHours() + lagos.getUTCMinutes() / 60;
}

// A UTC Date for a Lagos wall-clock hour, dayOffset days from `now`'s Lagos date.
function lagosTime(now, dayOffset, hour) {
  const lagos = new Date(now.getTime() + LAGOS_OFFSET_MS);
  return new Date(
    Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() + dayOffset, hour) -
      LAGOS_OFFSET_MS
  );
}

export function slotAvailable(slot, now = new Date()) {
  if (!slot) return false;
  if (slot.orderBeforeHour == null) return true;
  return lagosHour(now) < slot.orderBeforeHour;
}

// { start, end } for scheduled slots, null for Express.
export function slotWindow(slot, now = new Date()) {
  if (!slot || slot.startHour == null) return null;
  return {
    start: lagosTime(now, slot.dayOffset, slot.startHour),
    end: lagosTime(now, slot.dayOffset, slot.endHour),
  };
}

export function priceParcel(distanceKm, packageType, slotId) {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) throw new Error("Distance must be a positive number.");
  if (!PARCEL_PACKAGE_TYPES.includes(packageType)) throw new Error("Invalid package type.");
  const slot = findSlot(slotId);
  if (!slot) throw new Error("Invalid delivery time.");

  const distanceFee = Math.round(distanceKm * PRICE_PER_KM);
  const packageFee = PACKAGE_FEES[packageType] ?? PET_FEES[packageType];
  const price = BASE_FEE + distanceFee + packageFee;
  // Short trips cost at least the minimum, discounts included, so the
  // rider's pay never drops below it.
  const minimumTopUp = shortTripTopUp(price);
  const fullPrice = price + minimumTopUp;
  const total = slot.discount
    ? Math.max(MIN_DELIVERY_FEE, Math.round((fullPrice * (1 - slot.discount)) / 50) * 50)
    : fullPrice;

  return {
    distanceKm: Math.round(distanceKm * 10) / 10,
    baseFee: BASE_FEE,
    distanceFee,
    packageFee,
    expressFee: 0,
    minimumTopUp,
    fullPrice,
    slot: slot.id,
    saving: fullPrice - total,
    total,
  };
}

// Every option with its price and whether it can still be booked now.
export function slotOptions(distanceKm, packageType, now = new Date()) {
  return DELIVERY_SLOTS.map((slot) => ({
    id: slot.id,
    label: slot.label,
    hint: slot.hint,
    // Pets go straight there: no waiting for a window.
    available: slotAvailable(slot, now) && (!isPet(packageType) || slot.id === "Express"),
    ...priceParcel(distanceKm, packageType, slot.id),
  }));
}

const DAY = { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" };

// "Express", or "Tomorrow, 9am – 5pm" style text for a saved order.
export function describeSchedule(deliveryType, scheduledStart, scheduledEnd, now = new Date()) {
  if (!scheduledStart) {
    if (deliveryType === "Standard") return "Standard";
    return findSlot(deliveryType)?.label || deliveryType || "Standard";
  }
  const start = new Date(scheduledStart);
  const end = new Date(scheduledEnd || scheduledStart);
  const hour = (date) => {
    const h = new Date(date.getTime() + LAGOS_OFFSET_MS).getUTCHours();
    return `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
  };
  const today = lagosTime(now, 0, 0).getTime();
  const startDay = lagosTime(start, 0, 0).getTime();
  const day =
    startDay === today ? "Today" : startDay === today + 86400000 ? "Tomorrow" : start.toLocaleDateString("en-NG", DAY);
  return `${day}, ${hour(start)} – ${hour(end)}`;
}

export function isReleasedToRiders(delivery, now = new Date()) {
  if (!delivery?.scheduled_start) return true;
  return now.getTime() >= Date.parse(delivery.scheduled_start) - RELEASE_BEFORE_MS;
}

// Booking scheduled jobs ahead.
//   A rider may hold MAX_BOOKINGS future jobs. They can start one only once it
//   is released (30 min before its window). If they haven't started it
//   NO_SHOW_AFTER_MS after the window opens, it goes back to all riders.
//   Dropping it within LATE_DROP_BEFORE_MS of the window counts as a strike.
export const MAX_BOOKINGS = 3;
export const NO_SHOW_AFTER_MS = 60 * 60 * 1000;
export const LATE_DROP_BEFORE_MS = 12 * 60 * 60 * 1000;

export function canBookAhead(delivery, now = new Date()) {
  return Boolean(delivery?.scheduled_start) && !isReleasedToRiders(delivery, now);
}

export function isNoShow(delivery, now = new Date()) {
  return (
    delivery?.status === "booked" &&
    Boolean(delivery.scheduled_start) &&
    now.getTime() >= Date.parse(delivery.scheduled_start) + NO_SHOW_AFTER_MS
  );
}

export function isLateDrop(delivery, now = new Date()) {
  return Boolean(delivery?.scheduled_start) && now.getTime() >= Date.parse(delivery.scheduled_start) - LATE_DROP_BEFORE_MS;
}
