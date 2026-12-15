import { ArrowLeft, CreditCard, MapPin, MessageCircle, Package, RefreshCw, ShoppingBasket } from "lucide-react";
import { SUPPORT_PHONE_DISPLAY, supportWhatsAppLink } from "../../../shared/support.js";
import { canPayDeliveryFee, isErrand } from "../../../shared/deliveryState.js";
import ErrandSummary from "../Errand/ErrandSummary";
import { describeOrder, formatNaira, orderDayLabel, orderTime, orderTotal, storeName } from "./orderStatus";

const PAYMENT_LABELS = {
  paid: "Paid",
  pending: "Checking payment",
  unpaid: "Not paid yet",
};

export default function OrderDetailsPage({
  delivery,
  onBack,
  onTrack,
  onPay,
  isPaying,
  paymentCheck,
  onCheckPayment,
}) {
  const errand = isErrand(delivery);
  const info = describeOrder(delivery);
  const paymentStatus = delivery.paymentStatus ?? delivery.payment_status;
  const fee = Number(delivery.deliveryFee ?? delivery.delivery_fee ?? delivery.pricing?.total ?? 0);

  return (
    <div className="page order-details">
      <div className="page-header">
        <button className="back-button" onClick={onBack} aria-label="Back to my orders">
          <ArrowLeft size={19} />
        </button>
        <div>
          <span className="eyebrow">{errand ? "SHOPPING ORDER" : "DELIVERY ORDER"}</span>
          <h1>Order #{String(delivery.id).slice(0, 8).toUpperCase()}</h1>
          <p>
            {orderDayLabel(delivery.createdAt)} · {orderTime(delivery.createdAt)}
          </p>
        </div>
      </div>

      <section className={`order-status-card tone-${info.tone}`}>
        <span className="order-status-icon">
          {errand ? <ShoppingBasket size={22} /> : <Package size={22} />}
        </span>
        <div>
          <strong>{info.label}</strong>
          <p>{info.detail}</p>
        </div>
      </section>

      <section className="order-section">
        <div className="order-route large">
          <div>
            <span className="order-dot pickup" aria-hidden="true" />
            <p>
              <small>{errand ? "Store" : "Pickup"}</small>
              {errand ? storeName(delivery) : delivery.pickup}
            </p>
          </div>
          <div>
            <span className="order-dot dropoff" aria-hidden="true" />
            <p>
              <small>Drop-off</small>
              {delivery.dropoff}
            </p>
          </div>
        </div>
      </section>

      <section className="order-section">
        <h2>Details</h2>
        <dl className="order-rows">
          {delivery.recipientName && (
            <div>
              <dt>Recipient</dt>
              <dd>
                {delivery.recipientName}
                {delivery.recipientPhone ? ` · ${delivery.recipientPhone}` : ""}
              </dd>
            </div>
          )}
          {delivery.riderName && (
            <div>
              <dt>Rider</dt>
              <dd>{delivery.riderName}</dd>
            </div>
          )}
          <div>
            <dt>Speed</dt>
            <dd>{delivery.deliveryType || "Standard"}</dd>
          </div>
          <div>
            <dt>{errand ? "Shopping size" : "Package size"}</dt>
            <dd>{delivery.packageSize || "Small"}</dd>
          </div>
          {delivery.notes && (
            <div>
              <dt>Notes</dt>
              <dd>{delivery.notes}</dd>
            </div>
          )}
        </dl>
      </section>

      {errand && <ErrandSummary delivery={delivery} />}

      <section className="order-section">
        <h2>Payment</h2>
        <dl className="order-rows">
          <div>
            <dt>{errand ? "Errand & delivery fee" : "Delivery fee"}</dt>
            <dd>{formatNaira(fee)}</dd>
          </div>
          {errand && (
            <div>
              <dt>Groceries (paid upfront)</dt>
              <dd>{formatNaira(delivery.goods_budget)}</dd>
            </div>
          )}
          <div className="order-total">
            <dt>Total</dt>
            <dd>{formatNaira(orderTotal(delivery))}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd className={`order-payment ${paymentStatus === "paid" ? "paid" : ""}`}>
              {PAYMENT_LABELS[paymentStatus] || "Not confirmed"}
            </dd>
          </div>
        </dl>
      </section>

      {paymentStatus === "pending" && (
        <section className="order-payment-check" aria-live="polite">
          <strong>{paymentCheck?.checking ? "Checking your payment with Paystack…" : "We’re confirming your last payment"}</strong>
          <p>
            {paymentCheck?.message ||
              "If you already paid, it will be confirmed here. If the payment didn’t go through, the Pay button will come back."}
          </p>
          <button
            type="button"
            className="secondary-button full-width"
            onClick={onCheckPayment}
            disabled={paymentCheck?.checking}
          >
            <RefreshCw size={17} />
            {paymentCheck?.checking ? "Checking…" : "Check payment again"}
          </button>
        </section>
      )}

      <div className="order-actions">
        {canPayDeliveryFee(delivery) && (
          <button className="primary-button full-width" onClick={onPay} disabled={isPaying}>
            <CreditCard size={18} />
            {isPaying ? "Opening secure checkout…" : `Pay ${formatNaira(errand ? orderTotal(delivery) : fee)}`}
          </button>
        )}
        {info.group === "active" && (
          <button className={canPayDeliveryFee(delivery) ? "secondary-button full-width" : "primary-button full-width"} onClick={onTrack}>
            <MapPin size={18} />
            Track order
          </button>
        )}
        <a
          className="order-help-link"
          href={supportWhatsAppLink(
            `Hello HOKADA, I need help with order ${String(delivery.id).slice(0, 8).toUpperCase()}.`
          )}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle size={17} />
          Need help with this order? WhatsApp {SUPPORT_PHONE_DISPLAY}
        </a>
      </div>
    </div>
  );
}
