// Who may cancel what, and what it costs. Mirrors the
// enforce_delivery_status_transitions database trigger.
//
// Every new order is paid when booked. Cancelling a paid order refunds it to
// Hokada Change:
//   * before a rider accepts (or while a rider has only booked it ahead):
//     full refund;
//   * a parcel after a rider accepted, before pickup: refund minus
//     PARCEL_CANCEL_FEE, which goes to the rider for their time;
//   * a grocery errand after a rider accepted: not possible (the rider may
//     already be shopping).
// An unpaid order (checkout never finished) can be cancelled for free.

export const PARCEL_CANCEL_FEE = 300; // naira

export const CUSTOMER_CANCELLABLE_STATUSES = Object.freeze([
  "awaiting_payment",
  "searching",
  "pending",
  "booked",
  "accepted",
  "in_transit",
  "arrived",
]);

// Before a rider has committed to the trip.
const NO_RIDER_YET_STATUSES = Object.freeze(["searching", "pending", "booked"]);
// A rider accepted and is on the way to pickup (or at it).
const RIDER_ON_THE_WAY_STATUSES = Object.freeze(["accepted", "in_transit", "arrived"]);

function paymentStatusOf(delivery) {
  return delivery?.payment_status ?? delivery?.paymentStatus;
}

function kindOf(delivery) {
  return (delivery?.delivery_kind ?? delivery?.deliveryKind) === "errand" ? "errand" : "parcel";
}

// A paid order that can be cancelled with a FULL refund.
export function canRefundCancel(delivery) {
  if (paymentStatusOf(delivery) !== "paid") return false;
  if (kindOf(delivery) === "errand") {
    return delivery?.status === "searching" && !(delivery?.rider_id ?? delivery?.riderId);
  }
  return NO_RIDER_YET_STATUSES.includes(delivery?.status);
}

// Kept for older callers: errands use the same rule.
export function canRefundCancelErrand(delivery) {
  return kindOf(delivery) === "errand" && canRefundCancel(delivery);
}

// A paid parcel a rider is already heading to: cancellable with a fee.
export function canCancelWithFee(delivery) {
  return (
    kindOf(delivery) === "parcel" &&
    paymentStatusOf(delivery) === "paid" &&
    RIDER_ON_THE_WAY_STATUSES.includes(delivery?.status)
  );
}

// Naira kept from the refund if the customer cancels now.
export function cancellationFeeFor(delivery) {
  return canCancelWithFee(delivery) ? PARCEL_CANCEL_FEE : 0;
}

export function canCustomerCancel(delivery) {
  if (canRefundCancel(delivery) || canCancelWithFee(delivery)) return true;
  return (
    CUSTOMER_CANCELLABLE_STATUSES.includes(delivery?.status) &&
    // "pending" = a card checkout was opened; the server checks with
    // Paystack that it was never paid before cancelling.
    ["unpaid", "pending"].includes(paymentStatusOf(delivery))
  );
}
