// Customers may cancel an unpaid delivery (or one whose card checkout was
// abandoned) only before the package is collected. This mirrors the enforce_delivery_status_transitions DB trigger.
export const CUSTOMER_CANCELLABLE_STATUSES = Object.freeze([
  "awaiting_payment",
  "searching",
  "pending",
  "booked",
  "accepted",
  "in_transit",
  "arrived",
]);

function paymentStatusOf(delivery) {
  return delivery?.payment_status ?? delivery?.paymentStatus;
}

// A prepaid grocery errand can be cancelled (with a full refund) only while
// no rider has accepted it.
export function canRefundCancelErrand(delivery) {
  return (
    (delivery?.delivery_kind ?? delivery?.deliveryKind) === "errand" &&
    delivery?.status === "searching" &&
    !delivery?.rider_id &&
    paymentStatusOf(delivery) === "paid"
  );
}

export function canCustomerCancel(delivery) {
  if (canRefundCancelErrand(delivery)) return true;
  return (
    CUSTOMER_CANCELLABLE_STATUSES.includes(delivery?.status) &&
    // "pending" = a card checkout was opened; the server checks with
    // Paystack that it was never paid before cancelling.
    ["unpaid", "pending"].includes(paymentStatusOf(delivery))
  );
}
