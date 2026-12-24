// Single source of truth for HOKADA delivery pricing.
// Used by the API (authoritative price) and the frontend (display only).

// HOKADA can change these from Admin → Prices. The server loads the saved
// prices (setRates) and the apps fetch them from /api/prices; these `let`
// exports are live, so every importer sees the current value.
export let BASE_FEE = 800;
export let PRICE_PER_KM = 150;
export let EXPRESS_FEE = 500;
// The smallest a delivery can cost (short trips), so the rider still earns
// properly: ₦1,500 means at least ₦1,200 for the rider at 80%.
export let MIN_DELIVERY_FEE = 1500;

// Short trips are topped up to the minimum; returns the top-up (0 if none).
export function shortTripTopUp(price) {
  return Math.max(0, MIN_DELIVERY_FEE - price);
}
export const PACKAGE_FEES = { Small: 0, Medium: 300, Large: 700 };

export const PACKAGE_TYPES = Object.keys(PACKAGE_FEES);

// Pets travel as parcels: Express only, in a closed carrier, with riders who
// chose to carry pets. The extra covers the care and the trip on its own.
export const PET_TYPES = {
  "Small pet": { label: "Small pet", examples: "cat, puppy, rabbit or bird", fee: 10000 },
  "Medium pet": { label: "Medium dog", examples: "dog up to knee height", fee: 15000 },
};
export const PET_FEES = Object.fromEntries(Object.entries(PET_TYPES).map(([key, pet]) => [key, pet.fee]));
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

  const price = BASE_FEE + distanceFee + packageFee + expressFee;
  const minimumTopUp = shortTripTopUp(price);
  return {
    distanceKm: Math.round(distanceKm * 10) / 10,
    baseFee: BASE_FEE,
    distanceFee,
    packageFee,
    expressFee,
    minimumTopUp,
    total: price + minimumTopUp,
  };
}

// Grocery errands: the rider shops at an approved supermarket, then delivers.
// The customer picks items from a price list and prepays the errand fee plus
// the estimated basket total and a small price buffer. Anything the rider
// does not spend is credited to the customer's Hokada Change wallet.
export let ERRAND_SHOPPING_FEE = 1000;
// Smallest grocery order (items only), changeable in Admin → Prices.
export let MIN_GOODS_TOTAL = 3000;
// Supermarkets charge for shopping bags; this goes into the grocery money (Admin → Prices).
export let BAG_PRICE = 500;
// Refer a friend: the friend's discount on their first order, and the
// credit the person who invited them gets once that order is delivered.
export let REFERRAL_FRIEND = 500;
export let REFERRAL_REWARD = 500;
// Riders inviting: what the rider earns (withdrawable Rider Change) for a new
// rider HOKADA approves, and for a new customer whose first order is delivered.
export let RIDER_REFER_RIDER = 500;
export let RIDER_REFER_CUSTOMER = 500;
export const MAX_GOODS_TOTAL = 300000;
// Shelf prices move; the buffer lets the rider buy the full list anyway.
export const PRICE_BUFFER_RATE = 0.1;
export const MAX_BASKET_LINES = 30;
export const MAX_ITEM_QUANTITY = 50;
export const MIN_CUSTOM_ITEM_PRICE = 100;
export const MAX_CUSTOM_ITEM_PRICE = 300000;

// Each extra supermarket in the same order adds this, on top of the longer route.
export let EXTRA_STOP_FEE = 1000;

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

// The rider's share of the delivery fee (HOKADA keeps the rest).
// Pet jobs have their own share.
export let RIDER_SHARE = 0.8;
export let PET_RIDER_SHARE = 0.6;

export function riderShareFor(packageType) {
  return isPet(packageType) ? PET_RIDER_SHARE : RIDER_SHARE;
}

// Everything HOKADA can change from Admin, with the allowed range.
export const RATE_FIELDS = Object.freeze([
  { key: "baseFee", label: "Base fee (every delivery)", min: 0, max: 20000 },
  { key: "pricePerKm", label: "Price per km", min: 0, max: 5000 },
  { key: "minFee", label: "Smallest delivery price (short trips)", min: 0, max: 20000 },
  { key: "packageSmall", label: "Small package extra", min: 0, max: 20000 },
  { key: "packageMedium", label: "Medium package extra", min: 0, max: 20000 },
  { key: "packageLarge", label: "Large package extra", min: 0, max: 50000 },
  { key: "petSmall", label: "Small pet extra", min: 0, max: 200000 },
  { key: "petMedium", label: "Medium dog extra", min: 0, max: 200000 },
  { key: "shoppingFee", label: "Shopping fee (groceries)", min: 0, max: 20000 },
  { key: "extraStopFee", label: "Second supermarket extra", min: 0, max: 20000 },
  { key: "minGroceries", label: "Smallest shopping order (groceries)", min: 0, max: 100000 },
  { key: "bagPrice", label: "Shopping bag price (per bag)", min: 0, max: 5000 },
  { key: "referralFriend", label: "Refer a friend: friend's first-order discount", min: 0, max: 5000 },
  { key: "referralReward", label: "Refer a friend: reward for the inviter", min: 0, max: 5000 },
  { key: "riderReferRider", label: "Rider invites a rider: rider earns", min: 0, max: 10000 },
  { key: "riderReferCustomer", label: "Rider invites a customer: rider earns", min: 0, max: 10000 },
  { key: "riderPercent", label: "Rider's share, normal jobs (%)", min: 30, max: 95 },
  { key: "petRiderPercent", label: "Rider's share, pet jobs (%)", min: 30, max: 95 },
]);

export function currentRates() {
  return {
    baseFee: BASE_FEE,
    pricePerKm: PRICE_PER_KM,
    minFee: MIN_DELIVERY_FEE,
    packageSmall: PACKAGE_FEES.Small,
    packageMedium: PACKAGE_FEES.Medium,
    packageLarge: PACKAGE_FEES.Large,
    petSmall: PET_TYPES["Small pet"].fee,
    petMedium: PET_TYPES["Medium pet"].fee,
    shoppingFee: ERRAND_SHOPPING_FEE,
    extraStopFee: EXTRA_STOP_FEE,
    minGroceries: MIN_GOODS_TOTAL,
    bagPrice: BAG_PRICE,
    referralFriend: REFERRAL_FRIEND,
    referralReward: REFERRAL_REWARD,
    riderReferRider: RIDER_REFER_RIDER,
    riderReferCustomer: RIDER_REFER_CUSTOMER,
    riderPercent: Math.round(RIDER_SHARE * 100),
    petRiderPercent: Math.round(PET_RIDER_SHARE * 100),
  };
}

export const DEFAULT_RATES = Object.freeze(currentRates());

// Checks a set of prices; returns { rates } or { error }.
export function cleanRates(input) {
  const rates = {};
  for (const field of RATE_FIELDS) {
    const value = Number(input?.[field.key] ?? DEFAULT_RATES[field.key]);
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      return { error: `${field.label}: enter a whole number from ${field.min} to ${field.max.toLocaleString("en-NG")}.` };
    }
    rates[field.key] = value;
  }
  return { rates };
}

// Use these prices from now on (anything missing or invalid keeps the default).
export function setRates(input) {
  const { rates } = cleanRates({ ...DEFAULT_RATES, ...(input || {}) });
  const use = rates || DEFAULT_RATES;
  BASE_FEE = use.baseFee;
  PRICE_PER_KM = use.pricePerKm;
  MIN_DELIVERY_FEE = use.minFee;
  PACKAGE_FEES.Small = use.packageSmall;
  PACKAGE_FEES.Medium = use.packageMedium;
  PACKAGE_FEES.Large = use.packageLarge;
  PET_TYPES["Small pet"].fee = use.petSmall;
  PET_TYPES["Medium pet"].fee = use.petMedium;
  PET_FEES["Small pet"] = use.petSmall;
  PET_FEES["Medium pet"] = use.petMedium;
  ERRAND_SHOPPING_FEE = use.shoppingFee;
  EXTRA_STOP_FEE = use.extraStopFee;
  MIN_GOODS_TOTAL = use.minGroceries;
  BAG_PRICE = use.bagPrice;
  REFERRAL_FRIEND = use.referralFriend;
  REFERRAL_REWARD = use.referralReward;
  RIDER_REFER_RIDER = use.riderReferRider;
  RIDER_REFER_CUSTOMER = use.riderReferCustomer;
  RIDER_SHARE = use.riderPercent / 100;
  PET_RIDER_SHARE = use.petRiderPercent / 100;
  return use;
}

// What the rider earns on a job: the saved amount once delivered, otherwise
// the fee times the share saved on the delivery.
export function riderPayFor(delivery) {
  const earned = Number(delivery?.rider_earnings);
  if (earned > 0) return earned;
  const share = Number(delivery?.rider_share);
  return Math.round(Number(delivery?.delivery_fee || 0) * (share > 0 && share <= 1 ? share : riderShareFor(delivery?.package_type)));
}
