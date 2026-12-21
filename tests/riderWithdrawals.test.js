import test from "node:test";
import assert from "node:assert/strict";
import {
  WITHDRAW_DAILY_AUTO_MAX,
  isWithdrawalReference,
  lagosDayStart,
  statusFromPaystack,
  withdrawalPlan,
  withdrawalsAsPayments,
} from "../server/riderWithdrawals.js";
import { computeRiderBalance } from "../shared/riderMoney.js";

test("withdrawal amounts: minimum, whole naira, not more than earned", () => {
  assert.match(withdrawalPlan({ amount: 499, available: 5000, sentToday: 0 }).error, /from ₦500/);
  assert.match(withdrawalPlan({ amount: 600.5, available: 5000, sentToday: 0 }).error, /whole naira/);
  assert.match(withdrawalPlan({ amount: 6000, available: 5000, sentToday: 0 }).error, /up to ₦5,000/);
  assert.match(withdrawalPlan({ amount: 600, available: 300, sentToday: 0 }).error, /enough earnings/);
  assert.deepEqual(withdrawalPlan({ amount: 5000, available: 5000, sentToday: 0 }), { status: "sending" });
});

test("over the daily automatic amount waits for an admin", () => {
  assert.equal(withdrawalPlan({ amount: WITHDRAW_DAILY_AUTO_MAX, available: 1e6, sentToday: 0 }).status, "sending");
  assert.equal(withdrawalPlan({ amount: 1000, available: 1e6, sentToday: WITHDRAW_DAILY_AUTO_MAX }).status, "review");
  assert.equal(withdrawalPlan({ amount: 60000, available: 1e6, sentToday: 0 }).status, "review");
});

test("Lagos day starts at 23:00 UTC", () => {
  assert.equal(new Date(lagosDayStart(Date.parse("2026-12-21T10:00:00Z"))).toISOString(), "2026-12-20T23:00:00.000Z");
  assert.equal(new Date(lagosDayStart(Date.parse("2026-12-21T23:30:00Z"))).toISOString(), "2026-12-21T23:00:00.000Z");
});

test("Paystack transfer statuses", () => {
  assert.equal(statusFromPaystack("success"), "paid");
  assert.equal(statusFromPaystack("failed"), "failed");
  assert.equal(statusFromPaystack("reversed"), "failed");
  assert.equal(statusFromPaystack("otp"), "review");
  assert.equal(statusFromPaystack("pending"), "sending");
  assert.equal(isWithdrawalReference("hokada-wd-123"), true);
  assert.equal(isWithdrawalReference("hokada-tip-123"), false);
});

test("withdrawals on their way or paid come out of the balance; failed ones don't", () => {
  const deliveries = [{ status: "delivered", rider_earnings: 3000, delivery_kind: "parcel" }];
  const rows = [
    { id: "a", rider_id: "r", amount: 1000, status: "paid", created_at: "2026-12-21T10:00:00Z" },
    { id: "b", rider_id: "r", amount: 500, status: "sending", created_at: "2026-12-21T11:00:00Z" },
    { id: "c", rider_id: "r", amount: 900, status: "failed", created_at: "2026-12-21T12:00:00Z" },
  ];
  const balance = computeRiderBalance({ deliveries, payments: withdrawalsAsPayments(rows) });
  assert.equal(balance.paidOut, 1500);
  assert.equal(balance.netToPay, 1500);
});
