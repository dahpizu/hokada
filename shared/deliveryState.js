export function getDeliveryPaymentStatus(delivery) {
  return delivery?.payment_status ?? delivery?.paymentStatus ?? null;
}

// Grocery errands are prepaid, so "paid" does not mean "delivered" for them.
export function isErrand(delivery) {
  return (delivery?.delivery_kind ?? delivery?.deliveryKind) === "errand";
}

export function getDisplayDeliveryStatus(delivery) {
  if (!isErrand(delivery) && getDeliveryPaymentStatus(delivery) === "paid") {
    return "delivered";
  }
  return delivery?.status || "searching";
}

export function isDeliveryComplete(delivery) {
  if (isErrand(delivery)) return delivery?.status === "delivered";
  return (
    delivery?.status === "delivered" ||
    getDeliveryPaymentStatus(delivery) === "paid"
  );
}

export function canPayDeliveryFee(delivery) {
  const fee = Number(delivery?.delivery_fee ?? delivery?.deliveryFee);
  const payableStatuses = isErrand(delivery)
    ? ["awaiting_payment"]
    : ["arrived_at_dropoff", "delivered"];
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
