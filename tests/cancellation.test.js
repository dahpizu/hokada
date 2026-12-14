import test from "node:test";
import assert from "node:assert/strict";
import { canCustomerCancel } from "../shared/cancellation.js";

test("unpaid deliveries can be cancelled before collection", () => {
  for (const status of ["searching", "pending", "accepted", "in_transit", "arrived"]) {
    assert.equal(canCustomerCancel({ status, payment_status: "unpaid" }), true, status);
  }
});

test("deliveries cannot be cancelled once the package is collected", () => {
  for (const status of ["collected", "going_to_dropoff", "arrived_at_dropoff", "delivered"]) {
    assert.equal(canCustomerCancel({ status, payment_status: "unpaid" }), false, status);
  }
});

test("paid or pending-payment deliveries cannot be cancelled", () => {
  assert.equal(canCustomerCancel({ status: "searching", payment_status: "paid" }), false);
  assert.equal(canCustomerCancel({ status: "searching", payment_status: "pending" }), false);
});
