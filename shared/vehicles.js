// Rider vehicle types and the jobs each can take.
// maxKm: longest pickup → drop-off trip (null = no limit).
// packages: parcel / shopping sizes the vehicle can carry.

export const VEHICLE_TYPES = Object.freeze({
  bicycle: {
    label: "Bicycle",
    emoji: "🚲",
    maxKm: 5,
    packages: ["Small", "Medium"],
    summary: "Short trips up to 5 km · small and medium items",
  },
  scooter: {
    label: "Scooter",
    emoji: "🛵",
    maxKm: 15,
    packages: ["Small", "Medium", "Small pet"],
    summary: "Trips up to 15 km · small and medium items",
  },
  ladies_bike: {
    label: "Ladies bike",
    emoji: "🛵",
    maxKm: 15,
    packages: ["Small", "Medium", "Small pet"],
    summary: "Trips up to 15 km · small and medium items",
  },
  motorcycle: {
    label: "Motorcycle",
    emoji: "🏍️",
    maxKm: null,
    packages: ["Small", "Medium", "Large", "Small pet", "Medium pet"],
    summary: "Any distance · all sizes, including large items",
  },
});

export const VEHICLE_TYPE_IDS = Object.keys(VEHICLE_TYPES);
export const DEFAULT_VEHICLE_TYPE = "motorcycle";

export function isVehicleType(value) {
  return Object.hasOwn(VEHICLE_TYPES, value);
}

// distanceKm may be null when unknown; then only the size rule applies.
export function vehicleCanTake(vehicleType, distanceKm, packageType) {
  const vehicle = VEHICLE_TYPES[vehicleType] || VEHICLE_TYPES[DEFAULT_VEHICLE_TYPE];
  if (!vehicle.packages.includes(packageType)) return false;
  if (vehicle.maxKm == null || distanceKm == null) return true;
  return distanceKm <= vehicle.maxKm;
}
