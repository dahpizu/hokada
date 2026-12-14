import test from "node:test";
import assert from "node:assert/strict";
import { VEHICLE_TYPE_IDS, isVehicleType, vehicleCanTake } from "../shared/vehicles.js";

test("all four vehicle types exist", () => {
  assert.deepEqual(VEHICLE_TYPE_IDS, ["bicycle", "scooter", "ladies_bike", "motorcycle"]);
  assert.equal(isVehicleType("bicycle"), true);
  assert.equal(isVehicleType("car"), false);
});

test("bicycles only take short trips with small or medium items", () => {
  assert.equal(vehicleCanTake("bicycle", 4.5, "Small"), true);
  assert.equal(vehicleCanTake("bicycle", 5, "Medium"), true);
  assert.equal(vehicleCanTake("bicycle", 5.1, "Small"), false);
  assert.equal(vehicleCanTake("bicycle", 2, "Large"), false);
});

test("scooters and ladies bikes go up to 15 km", () => {
  assert.equal(vehicleCanTake("scooter", 14, "Medium"), true);
  assert.equal(vehicleCanTake("ladies_bike", 16, "Small"), false);
  assert.equal(vehicleCanTake("ladies_bike", 10, "Large"), false);
});

test("motorcycles take any distance and size", () => {
  assert.equal(vehicleCanTake("motorcycle", 60, "Large"), true);
});

test("unknown distance falls back to the size rule only", () => {
  assert.equal(vehicleCanTake("bicycle", null, "Small"), true);
  assert.equal(vehicleCanTake("bicycle", null, "Large"), false);
});
