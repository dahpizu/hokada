import test from "node:test";
import assert from "node:assert/strict";
import { computeRiderBalance } from "../shared/riderMoney.js";

test("a rider with no activity is owed nothing", () => {
  assert.deepEqual(computeRiderBalance({}), {
    earned: 0, paidOut: 0, owedEarnings: 0, groceryHeld: 0, floatInUse: 0, netToPay: 0,
    earnedDeliveries: 0, earnedShopping: 0, tips: 0, grocerySent: 0, grocerySpent: 0, groceryReturned: 0, groceryReimbursed: 0,
  });
});

test("earnings count only delivered jobs and subtract payouts", () => {
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "parcel", rider_earnings: 1200 },
      { status: "delivered", delivery_kind: "parcel", rider_earnings: "800" },
      { status: "going_to_dropoff", delivery_kind: "parcel", rider_earnings: 0 },
    ],
    payments: [{ kind: "payout", amount: 1500 }],
  });
  assert.equal(balance.earned, 2000);
  assert.equal(balance.owedEarnings, 500);
  assert.equal(balance.netToPay, 500);
});

test("unspent grocery money is deducted from the payout", () => {
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "errand", rider_earnings: 1600, float_sent: 20000, goods_spent: 18250 },
    ],
  });
  assert.equal(balance.groceryHeld, 1750);
  assert.equal(balance.netToPay, -150);
});

test("returned grocery money clears what the rider holds", () => {
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "errand", rider_earnings: 1600, float_sent: 20000, goods_spent: 18250 },
    ],
    payments: [{ kind: "float_returned", amount: 1750 }],
  });
  assert.equal(balance.groceryHeld, 0);
  assert.equal(balance.netToPay, 1600);
});

test("a rider who paid with their own money is paid back", () => {
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "errand", rider_earnings: 1000, float_sent: null, goods_spent: 5000 },
    ],
  });
  assert.equal(balance.groceryHeld, -5000);
  assert.equal(balance.netToPay, 6000);
});

test("grocery money for an errand in progress is not deducted yet", () => {
  const balance = computeRiderBalance({
    deliveries: [{ status: "arrived", delivery_kind: "errand", float_sent: 15000, goods_spent: null }],
  });
  assert.equal(balance.floatInUse, 15000);
  assert.equal(balance.groceryHeld, 0);
  assert.equal(balance.netToPay, 0);
});

test("paying a rider back for groceries they bought clears what HOKADA owes", async () => {
  const { computeRiderBalance } = await import("../shared/riderMoney.js");
  const balance = computeRiderBalance({
    deliveries: [{ status: "delivered", delivery_kind: "errand", rider_earnings: 1000, float_sent: null, goods_spent: 5000 }],
    payments: [
      { kind: "payout", amount: 1000 },
      { kind: "grocery_reimbursed", amount: 5000 },
    ],
  });
  assert.equal(balance.owedEarnings, 0);
  assert.equal(balance.groceryHeld, 0);
  assert.equal(balance.netToPay, 0);
});

test("a cancellation fee on a cancelled job counts as rider earnings", async () => {
  const { computeRiderBalance } = await import("../shared/riderMoney.js");
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "parcel", rider_earnings: 1000 },
      { status: "cancelled", delivery_kind: "parcel", rider_earnings: 300 },
      { status: "cancelled", delivery_kind: "parcel", rider_earnings: 0 },
    ],
  });
  assert.equal(balance.earned, 1300);
  assert.equal(balance.netToPay, 1300);
});

test("earnings are split into delivery and shopping pay, apart from grocery money", () => {
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "parcel", rider_earnings: 1200 },
      { status: "delivered", delivery_kind: "errand", rider_earnings: 900, float_sent: 20000, goods_spent: 18500 },
      { status: "collected", delivery_kind: "errand", rider_earnings: 0, float_sent: 10000 },
    ],
    payments: [{ kind: "float_returned", amount: 1000 }],
  });
  assert.equal(balance.earnedDeliveries, 1200);
  assert.equal(balance.earnedShopping, 900);
  assert.equal(balance.earned, 2100);
  assert.equal(balance.grocerySent, 20000);
  assert.equal(balance.grocerySpent, 18500);
  assert.equal(balance.groceryReturned, 1000);
  assert.equal(balance.groceryHeld, 500);
  assert.equal(balance.floatInUse, 10000);
  assert.equal(balance.netToPay, 1600);
});

test("paid tips go fully to the rider; unpaid ones don't count", () => {
  const balance = computeRiderBalance({
    deliveries: [
      { status: "delivered", delivery_kind: "parcel", rider_earnings: 1000, tip_status: "paid", tip_amount: "500" },
      { status: "delivered", delivery_kind: "parcel", rider_earnings: 1000, tip_status: "pending", tip_amount: 0 },
    ],
  });
  assert.equal(balance.tips, 500);
  assert.equal(balance.earned, 2500);
  assert.equal(balance.netToPay, 2500);
});
