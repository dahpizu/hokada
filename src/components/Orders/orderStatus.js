import { isErrand } from "../../../shared/deliveryState.js";
import { describeSchedule } from "../../../shared/deliverySlots.js";

// One plain-language status per order, used by the list and details pages.
// tone: colour of the status pill. group: which tab the order belongs to.
export function describeOrder(order) {
  const errand = isErrand(order);
  const status = order.status;
  const paid = (order.paymentStatus ?? order.payment_status) === "paid";

  if (status === "cancelled") {
    const refundKobo = Number(order.refund_amount_kobo ?? 0);
    const refunded = paid && order.refund_status === "credited" && refundKobo > 0;
    return {
      label: "Cancelled",
      tone: "grey",
      group: "cancelled",
      detail: refunded
        ? `This order was cancelled. ₦${Math.round(refundKobo / 100).toLocaleString("en-NG")} went back to your Hokada Change.`
        : paid && refundKobo > 0 && order.refund_status === "processing"
          ? `This order was cancelled. ₦${Math.round(refundKobo / 100).toLocaleString("en-NG")} is on its way back to your card or bank account (usually 5–10 working days).`
          : paid && refundKobo > 0 && order.refund_status === "refunded"
            ? `This order was cancelled. ₦${Math.round(refundKobo / 100).toLocaleString("en-NG")} was sent back to your card or bank account.`
            : "This order was cancelled.",
    };
  }
  if (status === "delivered") {
    return {
      label: "Delivered",
      tone: "green",
      group: "completed",
      detail: errand ? "Your shopping was delivered." : "Your package was delivered.",
    };
  }

  const active = (label, detail, tone = "blue", needsAction = false) => ({
    label,
    tone,
    group: "active",
    detail,
    needsAction,
  });

  switch (status) {
    case "awaiting_payment":
      if (order.riderName || order.rider_name) {
        return active(
          "Rider found · pay now",
          `${order.riderName || order.rider_name} is waiting. Pay within 10 minutes and they’ll set off.`,
          "amber",
          true
        );
      }
      return active(
        "Awaiting payment",
        errand ? "Pay to send a rider to the store." : "Pay to book your rider. Riders see your order once it’s paid.",
        "amber",
        true
      );
    case "searching":
    case "pending":
      return active(
        "Finding a rider",
        paid ? "We’re matching you with a nearby rider." : "Riders can see your order. You pay once one accepts."
      );
    case "booked":
      return active(
        "Rider booked",
        `${order.riderName || order.rider_name || "A rider"} will come ${describeSchedule(
          order.deliveryType ?? order.delivery_type,
          order.scheduledStart ?? order.scheduled_start,
          order.scheduledEnd ?? order.scheduled_end
        ).replace(/^(\w)/, (c) => c.toLowerCase())}.`
      );
    case "accepted":
      return active("Rider assigned", errand ? "Your rider is getting ready to go to the store." : "Your rider is getting ready for pickup.");
    case "in_transit":
      return active(errand ? "Going to store" : "Going to pickup", errand ? "Your rider is on the way to the store." : "Your rider is on the way to the pickup.");
    case "arrived":
      return active(errand ? "Shopping now" : "At pickup", errand ? "Your rider is buying your items." : "Your rider has reached the pickup.");
    case "collected":
    case "going_to_dropoff":
      return active("On the way", "Your rider is heading to the drop-off.", "orange");
    case "arrived_at_dropoff":
      if (!errand && (order.paymentStatus ?? order.payment_status) === "pending") {
        return active("Confirming payment", "We’re confirming your payment with Paystack. Don’t pay again.", "blue");
      }
      return !errand && !paid
        ? active("Payment due", "Your rider has arrived. Pay the delivery fee to finish.", "amber", true)
        : active("Rider has arrived", "Your rider is at the drop-off.", "orange");
    default:
      return active("In progress", "Your order is in progress.");
  }
}

// "Shoprite Ikeja — Obafemi Awolowo Way…" → "Shoprite Ikeja"
export function storeName(order) {
  const pickup = order.pickup || order.pickup_address || "";
  return pickup.split(" — ")[0];
}

export function orderTotal(order) {
  const fee = Number(order.deliveryFee ?? order.delivery_fee ?? order.pricing?.total ?? 0);
  const goods = isErrand(order) ? Number(order.goods_budget ?? 0) : 0;
  const discount = Number(order.discount_kobo ?? 0) / 100;
  return fee + goods + Number(order.service_fee ?? 0) - discount;
}

export function orderDayLabel(value) {
  if (!value) return "Earlier";
  const date = new Date(value);
  const today = new Date();
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(date)) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-NG", {
    weekday: days < 7 ? "long" : undefined,
    day: "numeric",
    month: "short",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

export function orderTime(value) {
  return value
    ? new Date(value).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", hour12: true })
    : "";
}

export function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}
