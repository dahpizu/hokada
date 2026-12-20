import { test } from "node:test";
import assert from "node:assert/strict";
import * as pricing from "../shared/pricing.js";

test("smallest shopping order defaults to 3000 and can be changed from Admin", () => {
  assert.equal(pricing.DEFAULT_RATES.minGroceries, 3000);
  pricing.setRates({ minGroceries: 5000 });
  assert.equal(pricing.MIN_GOODS_TOTAL, 5000);
  assert.equal(pricing.currentRates().minGroceries, 5000);
  assert.ok(pricing.cleanRates({ ...pricing.DEFAULT_RATES, minGroceries: -1 }).error);
  pricing.setRates(pricing.DEFAULT_RATES);
  assert.equal(pricing.MIN_GOODS_TOTAL, 3000);
});
