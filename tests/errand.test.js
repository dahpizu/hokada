import test from "node:test";
import assert from "node:assert/strict";
import {
  ERRAND_SHOPPING_FEE,
  MAX_ITEM_QUANTITY,
  describeBasketLine,
  isValidQuantity,
  priceBasket,
  priceBuffer,
  priceErrand,
  priceForDistance,
} from "../shared/pricing.js";
import {
  canPayDeliveryFee,
  getDisplayDeliveryStatus,
  isDeliveryComplete,
} from "../shared/deliveryState.js";
import { canCustomerCancel } from "../shared/cancellation.js";

const errand = (fields) => ({ delivery_kind: "errand", delivery_fee: 3000, ...fields });

test("errand fee is the delivery price plus the shopping fee", () => {
  const delivery = priceForDistance(8, "Medium", "Standard");
  const price = priceErrand(8, "Medium", "Standard");
  assert.equal(price.shoppingFee, ERRAND_SHOPPING_FEE);
  assert.equal(price.total, delivery.total + ERRAND_SHOPPING_FEE);
});

test("basket total is the estimated items plus a 10% price buffer", () => {
  const basket = priceBasket([
    { unitPrice: 9500, quantity: 2 }, // Mama Gold 5kg
    { unitPrice: 5200, quantity: 1 }, // Peak 400g
  ]);
  assert.equal(basket.itemsTotal, 24200);
  assert.equal(basket.buffer, 2500); // 2,420 rounded up to the next ₦100
  assert.equal(basket.goodsTotal, 26700);
});

test("price buffer rounds up to the next ₦100", () => {
  assert.equal(priceBuffer(1000), 100);
  assert.equal(priceBuffer(1001), 200);
  assert.equal(priceBuffer(0), 0);
});

test("item quantities must be whole numbers in range", () => {
  assert.equal(isValidQuantity(1), true);
  assert.equal(isValidQuantity(MAX_ITEM_QUANTITY), true);
  assert.equal(isValidQuantity(0), false);
  assert.equal(isValidQuantity(1.5), false);
  assert.equal(isValidQuantity(MAX_ITEM_QUANTITY + 1), false);
  assert.equal(isValidQuantity("2"), false);
});

test("basket lines read clearly on the rider's list", () => {
  assert.equal(
    describeBasketLine({ name: "Mama Gold Rice", size: "5kg", unitPrice: 9500, quantity: 2 }),
    "2 × Mama Gold Rice (5kg) — ₦9,500 each"
  );
});

test("a prepaid errand is not shown as delivered before hand-over", () => {
  const shopping = errand({ status: "arrived", payment_status: "paid" });
  assert.equal(getDisplayDeliveryStatus(shopping), "arrived");
  assert.equal(isDeliveryComplete(shopping), false);
  assert.equal(isDeliveryComplete(errand({ status: "delivered", payment_status: "paid" })), true);
});

test("errands are paid up front, not at drop-off", () => {
  assert.equal(canPayDeliveryFee(errand({ status: "awaiting_payment", payment_status: "unpaid" })), true);
  assert.equal(canPayDeliveryFee(errand({ status: "arrived_at_dropoff", payment_status: "unpaid" })), false);
});

test("paid errands can be cancelled only before a rider accepts", () => {
  assert.equal(canCustomerCancel(errand({ status: "searching", payment_status: "paid" })), true);
  assert.equal(
    canCustomerCancel(errand({ status: "accepted", payment_status: "paid", rider_id: "r1" })),
    false
  );
  assert.equal(canCustomerCancel(errand({ status: "awaiting_payment", payment_status: "unpaid" })), true);
});

test("parcels can be paid at booking, and older ones on arrival", () => {
  assert.equal(canPayDeliveryFee({ status: "awaiting_payment", payment_status: "unpaid", delivery_fee: 2000 }), true);
  assert.equal(canPayDeliveryFee({ status: "arrived_at_dropoff", payment_status: "unpaid", delivery_fee: 2000 }), true);
});
