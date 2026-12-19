import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PARCEL_CANCEL_FEE,
  canCustomerCancel,
  canRefundCancel,
  cancellationFeeFor,
} from "../shared/cancellation.js";
import { canPayDeliveryFee, getDisplayDeliveryStatus, isDeliveryComplete } from "../shared/deliveryState.js";
import { priceBasket, serviceFeeFor } from "../shared/pricing.js";

const parcel = (fields) => ({ delivery_kind: "parcel", delivery_fee: 1500, ...fields });
const errand = (fields) => ({ delivery_kind: "errand", delivery_fee: 2500, goods_budget: 11000, ...fields });

test("grocery service fee is 3% of the items, between ₦200 and ₦3,000", () => {
  assert.equal(serviceFeeFor(0), 0);
  assert.equal(serviceFeeFor(2000), 200);
  assert.equal(serviceFeeFor(10000), 300);
  assert.equal(serviceFeeFor(30000), 900);
  assert.equal(serviceFeeFor(31234), 950);
  assert.equal(serviceFeeFor(200000), 3000);
  const basket = priceBasket([{ unitPrice: 5000, quantity: 2 }]);
  assert.deepEqual(basket, { itemsTotal: 10000, buffer: 1000, goodsTotal: 11000, serviceFee: 300 });
});

test("parcels are paid at booking, and paid does not mean delivered", () => {
  assert.equal(canPayDeliveryFee(parcel({ status: "awaiting_payment", payment_status: "unpaid" })), true);
  assert.equal(canPayDeliveryFee(parcel({ status: "searching", payment_status: "paid" })), false);
  const paidSearching = parcel({ status: "searching", payment_status: "paid" });
  assert.equal(getDisplayDeliveryStatus(paidSearching), "searching");
  assert.equal(isDeliveryComplete(paidSearching), false);
  assert.equal(isDeliveryComplete(parcel({ status: "delivered", payment_status: "paid" })), true);
});

test("cancelling a paid parcel: free before a rider accepts, ₦300 after", () => {
  for (const status of ["searching", "booked"]) {
    const order = parcel({ status, payment_status: "paid" });
    assert.equal(canRefundCancel(order), true, status);
    assert.equal(cancellationFeeFor(order), 0, status);
  }
  for (const status of ["accepted", "in_transit", "arrived"]) {
    const order = parcel({ status, payment_status: "paid", rider_id: "r" });
    assert.equal(canCustomerCancel(order), true, status);
    assert.equal(cancellationFeeFor(order), PARCEL_CANCEL_FEE, status);
  }
  for (const status of ["collected", "going_to_dropoff", "arrived_at_dropoff", "delivered"]) {
    assert.equal(canCustomerCancel(parcel({ status, payment_status: "paid", rider_id: "r" })), false, status);
  }
});

test("a paid errand can only be cancelled before a rider accepts, never with a fee", () => {
  assert.equal(canRefundCancel(errand({ status: "searching", payment_status: "paid" })), true);
  const accepted = errand({ status: "accepted", payment_status: "paid", rider_id: "r" });
  assert.equal(canCustomerCancel(accepted), false);
  assert.equal(cancellationFeeFor(accepted), 0);
});

test("an unpaid order can be cancelled for free", () => {
  const order = parcel({ status: "awaiting_payment", payment_status: "unpaid" });
  assert.equal(canCustomerCancel(order), true);
  assert.equal(cancellationFeeFor(order), 0);
});
