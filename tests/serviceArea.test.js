import { test } from "node:test";
import assert from "node:assert/strict";
import { inServiceArea } from "../shared/serviceArea.js";

test("Lagos places are inside the delivery area", () => {
  for (const [name, lat, lng] of [
    ["Ikeja", 6.6018, 3.3515],
    ["Victoria Island", 6.4281, 3.4219],
    ["Lekki Phase 1", 6.4474, 3.4728],
    ["Ikorodu", 6.6194, 3.5105],
    ["Epe", 6.5841, 3.9834],
    ["Badagry", 6.4316, 2.8876],
    ["Ajah", 6.4698, 3.5852],
    ["Alagbado", 6.6704, 3.2659],
  ]) {
    assert.equal(inServiceArea(lat, lng), true, name);
  }
});

test("places outside Lagos are refused", () => {
  for (const [name, lat, lng] of [
    ["Abuja", 9.0765, 7.3986],
    ["Ibadan", 7.3775, 3.947],
    ["Abeokuta", 7.1475, 3.3619],
    ["Ijebu-Ode", 6.8194, 3.9173],
    ["Cotonou", 6.3703, 2.3912],
  ]) {
    assert.equal(inServiceArea(lat, lng), false, name);
  }
  assert.equal(inServiceArea(NaN, 3.4), false);
});
