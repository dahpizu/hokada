import { test } from "node:test";
import assert from "node:assert/strict";
import { riderLevel } from "../shared/riderTrust.js";

test("new riders start small and grow with jobs and ratings", () => {
  assert.equal(riderLevel({ completed: 0 }).level, "starter");
  assert.equal(riderLevel({ completed: 0 }).limit, 30000);
  assert.equal(riderLevel({ completed: 5 }).level, "trusted");
  assert.equal(riderLevel({ completed: 25, rating: 4.8, ratingCount: 6 }).level, "top");
  assert.equal(riderLevel({ completed: 25, rating: 4.5, ratingCount: 6 }).level, "trusted");
});

test("poor ratings bring a rider back to Starter", () => {
  assert.equal(riderLevel({ completed: 30, rating: 3.5, ratingCount: 10 }).level, "starter");
});

test("HOKADA can set the level by hand", () => {
  const set = riderLevel({ completed: 0, override: "top" });
  assert.equal(set.level, "top");
  assert.equal(set.setByHokada, true);
  assert.equal(riderLevel({ completed: 0, override: "nonsense" }).level, "starter");
});
