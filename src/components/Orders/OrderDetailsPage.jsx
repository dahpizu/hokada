import { ArrowLeft, CreditCard, MapPin, Package, RefreshCw, Repeat, ShoppingBasket } from "lucide-react";
import WhatsAppButton from "../WhatsAppButton";
import RateRider from "./RateRider";
import TipRider from "./TipRider";
import { canPayDeliveryFee, isErrand } from "../../../shared/deliveryState.js";
import { canCustomerCancel } from "../../../shared/cancellation.js";
import ErrandSummary from "../Errand/ErrandSummary";
import WalletPayToggle from "../WalletPayToggle";
import { walletSplit } from "../../lib/walletSplit";
import { describeSchedule } from "../../../shared/deliverySlots.js";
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
  wallet,
  onCancel,
  onOrderAgain,
  repeating = false,
}) {
  const errand = isErrand(delivery);
  const info = describeOrder(delivery);
  const paymentStatus = delivery.paymentStatus ?? delivery.payment_status;
  const canCancel =
    Boolean(onCancel) &&
    canCustomerCancel({
      status: delivery.status,
      payment_status: paymentStatus,
      delivery_kind: delivery.deliveryKind ?? delivery.delivery_kind,
      rider_id: delivery.rider_id ?? (delivery.riderName ? "assigned" : null),
    });
  const fee = Number(delivery.deliveryFee ?? delivery.delivery_fee ?? delivery.pricing?.total ?? 0);
  const walletAlreadyKobo = Number(delivery.walletPaidKobo ?? delivery.wallet_paid_kobo ?? 0);
  const amountDue = orderTotal(delivery) - walletAlreadyKobo / 100;
  const serviceFee = Number(delivery.service_fee ?? 0);
  const cancelFeeKobo = Number(delivery.cancellation_fee_kobo ?? 0);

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
        <WhatsAppButton
          className="page-header-whatsapp"
          label="Get help with this order on WhatsApp"
          message={`Hello HOKADA, I need help with order ${String(delivery.id).slice(0, 8).toUpperCase()}.`}
        />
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

      {delivery.status === "delivered" && <RateRider deliveryId={delivery.id} />}
      {delivery.status === "delivered" && (delivery.riderName || delivery.rider_name) && (
        <TipRider delivery={delivery} walletBalanceKobo={wallet?.balanceKobo || 0} />
      )}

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
            <dt>Delivery time</dt>
            <dd>{describeSchedule(delivery.deliveryType, delivery.scheduledStart, delivery.scheduledEnd)}</dd>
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
          {serviceFee > 0 && (
            <div>
              <dt>Service fee</dt>
              <dd>{formatNaira(serviceFee)}</dd>
            </div>
          )}
          {Number(delivery.discount_kobo || 0) > 0 && (
            <div className="order-discount">
              <dt>{delivery.discount_label || "Discount"}</dt>
              <dd>−{formatNaira(Number(delivery.discount_kobo) / 100)}</dd>
            </div>
          )}
          {cancelFeeKobo > 0 && (
            <div>
              <dt>Cancellation fee (paid to the rider)</dt>
              <dd>{formatNaira(cancelFeeKobo / 100)}</dd>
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
          <strong>{paymentCheck?.checking ? "Checking with Paystack…" : "Did you finish paying?"}</strong>
          <p>
            {paymentCheck?.message ||
              (canCancel
                ? "You left Paystack before your payment was confirmed. If you paid, tap the button below to check. If you didn’t pay and don’t want the order, tap Cancel order — you haven’t been charged."
                : "You left Paystack before your payment was confirmed. If you paid, tap the button below to check. If you didn’t, the Pay button will come back shortly.")}
          </p>
          <button
            type="button"
            className="secondary-button full-width"
            onClick={onCheckPayment}
            disabled={paymentCheck?.checking}
          >
            <RefreshCw size={17} />
            {paymentCheck?.checking ? "Checking…" : "I paid — check payment"}
          </button>
        </section>
      )}

      <div className="order-actions">
        {canPayDeliveryFee(delivery) && walletAlreadyKobo === 0 && (
          <WalletPayToggle wallet={wallet} amountNaira={amountDue} />
        )}
        {canPayDeliveryFee(delivery) && (
          <button className="primary-button full-width" onClick={onPay} disabled={isPaying}>
            <CreditCard size={18} />
            {isPaying
              ? "Opening secure checkout…"
              : walletAlreadyKobo === 0 && walletSplit(wallet, amountDue).usedNaira > 0
                ? walletSplit(wallet, amountDue).cardNaira === 0
                  ? "Pay with Hokada Change"
                  : `Pay ${formatNaira(walletSplit(wallet, amountDue).cardNaira)} by card`
                : `Pay ${formatNaira(amountDue)}`}
          </button>
        )}
        {canCancel && (
          <button type="button" className="secondary-button danger full-width" onClick={onCancel}>
            Cancel order
          </button>
        )}
        {info.group === "active" && (
          <button className={canPayDeliveryFee(delivery) ? "secondary-button full-width" : "primary-button full-width"} onClick={onTrack}>
            <MapPin size={18} />
            Track order
          </button>
        )}
        {onOrderAgain && info.group !== "active" && (
          <button
            type="button"
            className={info.group === "completed" ? "primary-button full-width" : "secondary-button full-width"}
            onClick={onOrderAgain}
            disabled={repeating}
          >
            <Repeat size={18} />
            {repeating ? "Copying your order…" : "Order again"}
          </button>
        )}
      </div>
    </div>
  );
}
