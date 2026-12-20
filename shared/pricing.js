// Single source of truth for HOKADA delivery pricing.
// Used by the API (authoritative price) and the frontend (display only).

export const BASE_FEE = 800;
export const PRICE_PER_KM = 150;
export const EXPRESS_FEE = 500;
export const PACKAGE_FEES = Object.freeze({ Small: 0, Medium: 300, Large: 700 });

export const PACKAGE_TYPES = Object.keys(PACKAGE_FEES);

// Pets travel as parcels: Express only, in a closed carrier, with riders who
// chose to carry pets. The extra covers the care and the trip on its own.
export const PET_TYPES = Object.freeze({
  "Small pet": { label: "Small pet", examples: "cat, puppy, rabbit or bird", fee: 2000 },
  "Medium pet": { label: "Medium dog", examples: "dog up to knee height", fee: 4000 },
});
export const PET_FEES = Object.freeze(
  Object.fromEntries(Object.entries(PET_TYPES).map(([key, pet]) => [key, pet.fee]))
);
export const PARCEL_PACKAGE_TYPES = [...PACKAGE_TYPES, ...Object.keys(PET_TYPES)];
export const PET_RULES = Object.freeze([
  "The pet is in a closed carrier or cage the rider can hold or strap on.",
  "Someone is at the drop-off to receive it.",
  "It is not a dangerous animal, and it is healthy enough to travel.",
]);

export function isPet(packageType) {
  return Object.hasOwn(PET_TYPES, packageType ?? "");
}

// "Small pet (cat…)" / "Medium package" for screens.
export function packageLabel(packageType) {
  return isPet(packageType) ? `🐾 ${PET_TYPES[packageType].label}` : `${packageType} package`;
}
export const DELIVERY_TYPES = ["Standard", "Express"];

// Used only when the road-routing service is unavailable: straight-line
// distance is scaled up to approximate road distance in a city.
export const ROAD_DISTANCE_FACTOR = 1.4;
export const FALLBACK_SPEED_KMH = 20;

export function priceForDistance(distanceKm, packageType, deliveryType) {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    throw new Error("Distance must be a positive number.");
  }
  if (!PACKAGE_TYPES.includes(packageType)) {
    throw new Error("Invalid package type.");
  }
  if (!DELIVERY_TYPES.includes(deliveryType)) {
    throw new Error("Invalid delivery type.");
  }

  const distanceFee = Math.round(distanceKm * PRICE_PER_KM);
  const packageFee = PACKAGE_FEES[packageType];
  const expressFee = deliveryType === "Express" ? EXPRESS_FEE : 0;

  return {
    distanceKm: Math.round(distanceKm * 10) / 10,
    baseFee: BASE_FEE,
    distanceFee,
    packageFee,
    expressFee,
    total: BASE_FEE + distanceFee + packageFee + expressFee,
  };
}

// Grocery errands: the rider shops at an approved supermarket, then delivers.
// The customer picks items from a price list and prepays the errand fee plus
// the estimated basket total and a small price buffer. Anything the rider
// does not spend is credited to the customer's Hokada Change wallet.
export const ERRAND_SHOPPING_FEE = 1000;
export const MIN_GOODS_TOTAL = 500;
export const MAX_GOODS_TOTAL = 300000;
// Shelf prices move; the buffer lets the rider buy the full list anyway.
export const PRICE_BUFFER_RATE = 0.1;
export const MAX_BASKET_LINES = 30;
export const MAX_ITEM_QUANTITY = 50;
export const MIN_CUSTOM_ITEM_PRICE = 100;
export const MAX_CUSTOM_ITEM_PRICE = 300000;

// Each extra supermarket in the same order adds this, on top of the longer route.
export const EXTRA_STOP_FEE = 1000;

export function priceErrand(distanceKm, packageType, deliveryType, extraStops = 0) {
  const delivery = priceForDistance(distanceKm, packageType, deliveryType);
  const extraStopFee = EXTRA_STOP_FEE * Math.max(0, Math.floor(Number(extraStops) || 0));
  return {
    ...delivery,
    shoppingFee: ERRAND_SHOPPING_FEE,
    extraStopFee,
    total: delivery.total + ERRAND_SHOPPING_FEE + extraStopFee,
  };
}

// Grocery service fee: 3% of the items (not the price buffer), at least ₦200
// and at most ₦3,000, rounded to the nearest ₦50. HOKADA keeps it: it pays the
// card fee on the whole basket and the cost of sending the rider grocery money.
export const SERVICE_FEE_RATE = 0.03;
export const MIN_SERVICE_FEE = 200;
export const MAX_SERVICE_FEE = 3000;

export function serviceFeeFor(itemsTotal) {
  if (!Number.isFinite(itemsTotal) || itemsTotal <= 0) return 0;
  const fee = Math.round((itemsTotal * SERVICE_FEE_RATE) / 50) * 50;
  return Math.min(MAX_SERVICE_FEE, Math.max(MIN_SERVICE_FEE, fee));
}

// Buffer rounded up to the next ₦100.
export function priceBuffer(itemsTotal) {
  return Math.ceil((itemsTotal * PRICE_BUFFER_RATE) / 100) * 100;
}

// lines: [{ unitPrice, quantity }]. Returns totals in whole naira.
export function priceBasket(lines) {
  const itemsTotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const buffer = priceBuffer(itemsTotal);
  return { itemsTotal, buffer, goodsTotal: itemsTotal + buffer, serviceFee: serviceFeeFor(itemsTotal) };
}

export function isValidQuantity(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_ITEM_QUANTITY;
}

// "2 × Mama Gold Rice (5kg) — ₦9,500 each"
export function describeBasketLine(line) {
  const size = line.size ? ` (${line.size})` : "";
  return `${line.quantity} × ${line.name}${size} — ₦${line.unitPrice.toLocaleString("en-NG")} each`;
}

// Great-circle distance in kilometres.
export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateRoadRoute(pickupLat, pickupLng, dropoffLat, dropoffLng) {
  // Never price a trip below 1 km, even for very close points.
  const distanceKm = Math.max(
    1,
    haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng) * ROAD_DISTANCE_FACTOR
  );
  return {
    distanceKm,
    durationMinutes: Math.ceil((distanceKm / FALLBACK_SPEED_KMH) * 60),
  };
}
