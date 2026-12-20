import { useState } from "react";
import { Receipt, ShoppingBasket, Wallet } from "lucide-react";
import ErrandItemList from "./ErrandItemList";
import { customerApiRequest } from "../../lib/customerApi";
import { canCustomerCancel } from "../../../shared/cancellation.js";
import { currentStopIndex, errandStops } from "../../../shared/errandStops.js";

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

const REFUND_LABELS = {
  none: "No change this time — the rider used the full grocery amount.",
  credited: "Your change was added to your Hokada Change wallet.",
  pending: "Refund in progress via Paystack.",
  processing: "Refund on its way to your card or bank account (this can take a few working days).",
  refunded: "Refunded to your original payment method.",
  failed: "Refund delayed — HOKADA support will complete it.",
};

// A cancelled order gives back every part of what was paid: the card part
// through Paystack and the Hokada Change part to the wallet.
function cancelledRefundText(refundStatus, refundKobo, walletKobo) {
  // "credited": everything (card and Hokada Change parts) went to the wallet.
  if (refundStatus === "credited") {
    const totalKobo = Number(refundKobo) || walletKobo;
    return totalKobo > 0
      ? `Fully refunded ${formatNaira(totalKobo / 100)} to your Hokada Change. Use it on your next order or withdraw it to your bank.`
      : "Order cancelled.";
  }
  const cardKobo = Number(refundKobo) || 0;
  const totalKobo = cardKobo + walletKobo;
  const parts = [
    cardKobo > 0 &&
      `${formatNaira(cardKobo / 100)} ${
        refundStatus === "refunded"
          ? "back to the card or bank account you paid with"
          : refundStatus === "failed"
            ? "to the card or bank account you paid with (delayed, HOKADA support will complete it)"
            : "on its way to the card or bank account you paid with (this can take a few working days)"
      }`,
    walletKobo > 0 && `${formatNaira(walletKobo / 100)} back to your Hokada Change`,
  ].filter(Boolean);
  if (!parts.length) return "Order cancelled.";
  return `Fully refunded ${formatNaira(totalKobo / 100)}: ${parts.join(" and ")}.`;
}

// Errand details shown on the customer's tracking page.
export default function ErrandSummary({ delivery, onCancel }) {
  const [receiptError, setReceiptError] = useState("");
  const [openingReceipt, setOpeningReceipt] = useState(false);

  const budget = Number(delivery.goods_budget ?? delivery.goodsBudget);
  const spentValue = delivery.goods_spent ?? delivery.goodsSpent;
  const spent = spentValue == null ? null : Number(spentValue);
  const refundStatus = delivery.refund_status ?? delivery.refundStatus;
  const refundKobo = delivery.refund_amount_kobo ?? delivery.refundAmountKobo;
  const walletKobo = Number(delivery.wallet_paid_kobo ?? delivery.walletPaidKobo ?? 0);
  const shoppingList = delivery.shopping_list ?? delivery.shoppingList ?? "";
  const propItems = delivery.errand_items ?? delivery.errandItems;
  // The answer's response is newer than the props until the next update.
  const [answered, setAnswered] = useState(null);
  const items = answered?.source === propItems ? answered.items : propItems;
  const [choosing, setChoosing] = useState(null);
  const [choiceError, setChoiceError] = useState("");
  const shopping = delivery.status === "arrived" && spentValue == null;
  const stops = errandStops(delivery);
  const atShop = stops ? currentStopIndex(delivery) : 0;

  async function chooseForItem(index, choice) {
    setChoosing(index);
    setChoiceError("");
    try {
      const result = await customerApiRequest(
        `/api/deliveries/${encodeURIComponent(delivery.id)}/items/${index}/choice`,
        { method: "POST", body: JSON.stringify({ choice }) }
      );
      setAnswered({ source: propItems, items: result.delivery.errand_items });
    } catch (error) {
      setChoiceError(error.message);
    } finally {
      setChoosing(null);
    }
  }

  async function openReceipt(stopIndex) {
    // Open the tab synchronously so pop-up blockers allow it.
    const receiptWindow = window.open("", "_blank");
    try {
      setOpeningReceipt(true);
      setReceiptError("");
      const { url } = await customerApiRequest(
        `/api/deliveries/${encodeURIComponent(delivery.id)}/receipt${Number.isInteger(stopIndex) ? `?stop=${stopIndex}` : ""}`
      );
      if (receiptWindow) receiptWindow.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      receiptWindow?.close();
      setReceiptError(error.message);
    } finally {
      setOpeningReceipt(false);
    }
  }

  return (
    <section className="review-card errand-summary">
      <div className="errand-summary-head">
        <ShoppingBasket size={20} />
        <span className="eyebrow">GROCERY ERRAND</span>
      </div>

      {Array.isArray(items) && items.length ? (
        <>
          {stops && shopping && atShop < stops.length && (
            <p className="errand-shop-progress">
              🛒 Shopping at shop {atShop + 1} of {stops.length}: <strong>{stops[atShop].name}</strong>
            </p>
          )}
          <ErrandItemList
            items={items}
            canChoose={shopping}
            onChoose={chooseForItem}
            choosing={choosing}
            shopNames={stops ? stops.map((stop) => stop.name) : null}
          />
          {choiceError && <p className="errand-choice-error">{choiceError}</p>}
        </>
      ) : (
        <pre className="errand-list">{shoppingList}</pre>
      )}

      <div className="review-row">
        <span>Paid for groceries</span>
        <strong>{formatNaira(budget)}</strong>
      </div>

      {spent != null && (
        <>
          <div className="review-row">
            <span>{stops ? "Spent at the shops" : "Spent at store"}</span>
            <strong>{formatNaira(spent)}</strong>
          </div>
          <div className="review-row errand-change-row">
            <span>
              <Wallet size={16} /> Your change
            </span>
            <strong>{formatNaira(Math.max(0, budget - spent))}</strong>
          </div>
          {stops ? (
            stops.map((stop, index) =>
              stop.receiptPath ? (
                <button
                  key={stop.name}
                  type="button"
                  className="secondary-button full-width"
                  onClick={() => openReceipt(index)}
                  disabled={openingReceipt}
                >
                  <Receipt size={18} />
                  {openingReceipt ? "Opening receipt…" : `${stop.name} receipt (${formatNaira(stop.spent)})`}
                </button>
              ) : (
                <p key={stop.name} className="errand-shop-skipped">
                  Nothing on your {stop.name} list was available there.
                </p>
              )
            )
          ) : (
            <button
              type="button"
              className="secondary-button full-width"
              onClick={() => openReceipt()}
              disabled={openingReceipt}
            >
              <Receipt size={18} />
              {openingReceipt ? "Opening receipt…" : "View store receipt"}
            </button>
          )}
        </>
      )}

      {refundStatus && delivery.status === "cancelled" ? (
        <p className="errand-refund">{cancelledRefundText(refundStatus, refundKobo, walletKobo)}</p>
      ) : (
        refundStatus && (
          <p className="errand-refund">
            {REFUND_LABELS[refundStatus]}
            {refundKobo > 0 && refundStatus !== "none" && ` (${formatNaira(refundKobo / 100)})`}
          </p>
        )
      )}

      {receiptError && <p className="live-price-hint live-price-error">{receiptError}</p>}

      {onCancel && canCustomerCancel(delivery) && (
        <button type="button" className="secondary-button full-width" onClick={onCancel}>
          Cancel errand
        </button>
      )}
    </section>
  );
}
