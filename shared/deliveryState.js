export function getDeliveryPaymentStatus(delivery) {
  return delivery?.payment_status ?? delivery?.paymentStatus ?? null;
}

export function isErrand(delivery) {
  return (delivery?.delivery_kind ?? delivery?.deliveryKind) === "errand";
}

// Every order is paid when booked, so "paid" never means "delivered".
// (Older parcels were paid at the drop-off; the server marked those
// delivered in the same step, so their status already says so.)
export function getDisplayDeliveryStatus(delivery) {
  return delivery?.status || "searching";
}

export function isDeliveryComplete(delivery) {
  return delivery?.status === "delivered";
}

export function canPayDeliveryFee(delivery) {
  const fee = Number(delivery?.delivery_fee ?? delivery?.deliveryFee);
  // Parcels: at booking now; "arrived_at_dropoff" covers older pay-on-arrival orders.
  const payableStatuses = isErrand(delivery)
    ? ["awaiting_payment"]
    : ["awaiting_payment", "arrived_at_dropoff"];
  return (
    payableStatuses.includes(delivery?.status) &&
    getDeliveryPaymentStatus(delivery) === "unpaid" &&
    Number.isFinite(fee) &&
    fee >= 1
  );
}

// Customer and rider can chat for the whole trip, from the moment a rider
// accepts until the order is delivered.
export const CHAT_STATUSES = Object.freeze([
  "accepted",
  "in_transit",
  "arrived",
  "collected",
  "going_to_dropoff",
  "arrived_at_dropoff",
]);

export function isChatAvailableStatus(status) {
  return CHAT_STATUSES.includes(status);
}
