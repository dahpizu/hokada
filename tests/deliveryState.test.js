import test from "node:test";
import assert from "node:assert/strict";
import {
  canPayDeliveryFee,
  getDisplayDeliveryStatus,
  getDeliveryPaymentStatus,
  isChatAvailableStatus,
  isDeliveryComplete,
} from "../shared/deliveryState.js";

test("a paid order is only complete once delivered (orders are paid at booking)", () => {
  for (const delivery of [
    { status: "arrived_at_dropoff", payment_status: "paid" },
    { status: "arrived_at_dropoff", paymentStatus: "paid" },
  ]) {
    assert.equal(getDeliveryPaymentStatus(delivery), "paid");
    assert.equal(getDisplayDeliveryStatus(delivery), "arrived_at_dropoff");
    assert.equal(isDeliveryComplete(delivery), false);
  }
  assert.equal(isDeliveryComplete({ status: "delivered", payment_status: "paid" }), true);
});

test("unpaid arrival remains at drop-off and can be paid only with a valid fee", () => {
  const payable = {
    status: "arrived_at_dropoff",
    payment_status: "unpaid",
    delivery_fee: 2632,
  };
  assert.equal(getDisplayDeliveryStatus(payable), "arrived_at_dropoff");
  assert.equal(canPayDeliveryFee(payable), true);
  assert.equal(canPayDeliveryFee({ ...payable, delivery_fee: 0 }), false);
  assert.equal(canPayDeliveryFee({ ...payable, payment_status: "pending" }), false);
});

test("chat is available for the whole trip once a rider accepts", () => {
  for (const status of ["accepted", "in_transit", "arrived", "collected", "going_to_dropoff", "arrived_at_dropoff"]) {
    assert.equal(isChatAvailableStatus(status), true, status);
  }
  for (const status of ["awaiting_payment", "searching", "pending", "delivered", "cancelled"]) {
    assert.equal(isChatAvailableStatus(status), false, status);
  }
});

test("delivered status remains complete", () => {
  assert.equal(
    isDeliveryComplete({ status: "delivered", payment_status: "paid" }),
    true
  );
});
