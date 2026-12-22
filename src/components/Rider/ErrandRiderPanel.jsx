import { useState } from "react";
import { compressPhoto } from "../../lib/compressPhoto";
import { Camera, Receipt, ShoppingBasket } from "lucide-react";
import { riderSupabase } from "../../lib/supabase";
import { riderApiRequest } from "../../lib/riderApi";
import ErrandItemList from "../Errand/ErrandItemList";
import { itemsLeftToCheck, nothingFound } from "../../../shared/errandItems.js";
import {
  currentStopIndex,
  directionsUrl,
  errandStops,
  linesAtStop,
  linesLeftAtStop,
  nothingFoundAtStop,
  spentAtStops,
} from "../../../shared/errandStops.js";

const RECEIPT_BUCKET = "errand-receipts";

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}


// Shopping list and budget, shown on both the job offer and the active job.
export function ErrandJobDetails({ delivery, onUpdated, onClosed }) {
  const hasItems = Array.isArray(delivery.errand_items) && delivery.errand_items.length > 0;
  const shopping = Boolean(onUpdated) && delivery.status === "arrived" && delivery.goods_spent == null;
  const stops = errandStops(delivery);
  return (
    <div className="rider-errand-details">
      <div className="rider-errand-badge">
        <ShoppingBasket size={16} />
        {stops ? `GROCERY ERRAND · ${stops.length} SHOPS` : "GROCERY ERRAND"}
      </div>
      {Array.isArray(delivery.errand_items) && delivery.errand_items.some((line) => line?.adult) && (
        <div className="rider-adult-note">
          <strong>🔞 18+ items on this list</strong>
          <p>Only hand them to someone 18 or older. If you’re not sure, ask for ID. If they can’t show it, keep those items and call HOKADA.</p>
        </div>
      )}
      {delivery.is_gift && (
        <div className="rider-gift-note">
          <strong>🎁 This is a gift</strong>
          <p>Don’t show the receiver the prices or the receipt. Keep the receipt in your bag.</p>
          {delivery.gift_message && (
            <blockquote>
              “{delivery.gift_message}”
              <small>Read or show this note to {delivery.recipient_name || "the receiver"} when you hand it over.</small>
            </blockquote>
          )}
        </div>
      )}
      {stops && !shopping && (
        <ol className="rider-errand-shops">
          {stops.map((stop) => (
            <li key={stop.name}>
              <strong>{stop.name}</strong>
              <span>{stop.address}</span>
            </li>
          ))}
        </ol>
      )}
      {hasItems && shopping ? (
        <ShoppingChecklist delivery={delivery} onUpdated={onUpdated} onClosed={onClosed} />
      ) : hasItems ? (
        <ErrandItemList items={delivery.errand_items} shopNames={stops ? stops.map((stop) => stop.name) : null} />
      ) : (
        <pre className="rider-errand-list">{delivery.shopping_list}</pre>
      )}
      <div className="rider-errand-budget">
        <span>Spend up to</span>
        <strong>{formatNaira(delivery.goods_budget)}</strong>
      </div>
      {delivery.goods_spent != null && (
        <div className="rider-errand-budget">
          <span>Spent at the shop</span>
          <strong>{formatNaira(delivery.goods_spent)}</strong>
        </div>
      )}
      <GroceryMoneyNote delivery={delivery} />
    </div>
  );
}

// At the shop: mark each item found or not found. A missing item asks the
// customer (in chat and by notification) whether to get a similar one.
function ShoppingChecklist({ delivery, onUpdated, onClosed }) {
  const [busy, setBusy] = useState(null);
  const [replacing, setReplacing] = useState(null);
  const [replacement, setReplacement] = useState("");
  const [error, setError] = useState("");
  const stops = errandStops(delivery);
  const stopIndex = stops ? currentStopIndex(delivery) : 0;
  const stop = stops?.[stopIndex];
  // [{ line, index }]: just this shop's lines on a two-shop order.
  const rows = stops
    ? linesAtStop(delivery, stopIndex)
    : delivery.errand_items.map((line, index) => ({ line, index }));
  const left = stops ? linesLeftAtStop(delivery, stopIndex) : itemsLeftToCheck(delivery);
  // Everything on the whole order is missing: close it with a full refund.
  const noneFound = nothingFound(delivery);
  // Two shops: nothing at this shop, but the order goes on.
  const noneHere = Boolean(stops) && !noneFound && nothingFoundAtStop(delivery, stopIndex);
  const [closing, setClosing] = useState(false);
  const [skipping, setSkipping] = useState(false);

  async function skipShop() {
    const last = stopIndex === stops.length - 1;
    const message = last
      ? `Nothing from the ${stop.name} list is here. Finish shopping and take what you bought at the first shop to the customer?`
      : `Nothing from the ${stop.name} list is here. Go on to ${stops[stopIndex + 1].name}?`;
    if (!window.confirm(message)) return;
    setSkipping(true);
    setError("");
    try {
      const result = await riderApiRequest(`/api/rider/deliveries/${encodeURIComponent(delivery.id)}/skip-shop`, {
        method: "POST",
      });
      onUpdated(result.delivery);
    } catch (skipError) {
      setError(skipError.message);
    } finally {
      setSkipping(false);
    }
  }

  async function closeNothingFound() {
    if (!window.confirm("Close this order? The customer gets a full refund and you won't buy anything.")) return;
    setClosing(true);
    setError("");
    try {
      await riderApiRequest(`/api/rider/deliveries/${encodeURIComponent(delivery.id)}/nothing-found`, {
        method: "POST",
      });
      onClosed?.("Order closed. The customer has been refunded. Send back the grocery money HOKADA sent you.");
    } catch (closeError) {
      setError(closeError.message);
      setClosing(false);
    }
  }

  async function mark(index, status, extra = {}) {
    setBusy(index);
    setError("");
    try {
      const result = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(delivery.id)}/items/${index}`,
        { method: "POST", body: JSON.stringify({ status, ...extra }) }
      );
      onUpdated(result.delivery);
      setReplacing(null);
      setReplacement("");
    } catch (markError) {
      setError(markError.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rider-checklist">
      {stops && <ShopProgress delivery={delivery} stops={stops} stopIndex={stopIndex} />}
      <div className="rider-checklist-head">
        <strong>{stop ? `${stop.name} list` : "Shopping list"}</strong>
        <span>{left === 0 ? "All items checked ✓" : `${rows.length - left} of ${rows.length} checked`}</span>
      </div>

      <ul>
        {rows.map(({ line, index }) => {
          const status = line.shopStatus;
          const isBusy = busy === index;
          return (
            <li key={`${line.itemId || line.name}-${index}`} className={status ? `is-${status}` : ""}>
              <div className="rider-checklist-item">
                <span className="rider-checklist-qty">{line.quantity}×</span>
                <span className="rider-checklist-name">
                  {line.name}
                  {line.size && <small>{line.size}</small>}
                  <small>about {formatNaira(Number(line.unitPrice) * Number(line.quantity))}</small>
                </span>
              </div>

              {!status && (
                <div className="rider-checklist-actions">
                  <button type="button" className="found" disabled={isBusy} onClick={() => mark(index, "found")}>
                    ✓ Found
                  </button>
                  <button type="button" className="missing" disabled={isBusy} onClick={() => mark(index, "not_found")}>
                    ✕ Not found
                  </button>
                </div>
              )}

              {status === "found" && (
                <div className="rider-checklist-done">
                  <span className="found">✓ Found</span>
                  <button type="button" disabled={isBusy} onClick={() => mark(index, null)}>Undo</button>
                </div>
              )}

              {status === "not_found" && (
                <div className="rider-checklist-missing">
                  <p>
                    {line.customerChoice === "similar"
                      ? "👍 Customer says: get a similar one."
                      : line.customerChoice === "skip"
                        ? "🚫 Customer says: skip it. Don't buy it."
                        : "⏳ Asked the customer in chat. Wait for their answer, or skip it if they don't reply."}
                  </p>
                  {replacing === index ? (
                    <form
                      className="rider-replace-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        mark(index, "replaced", { replacement });
                      }}
                    >
                      <input
                        value={replacement}
                        onChange={(event) => setReplacement(event.target.value)}
                        placeholder="What did you buy instead? e.g. Royal Stallion 5kg"
                        maxLength={80}
                        autoFocus
                      />
                      <button type="submit" disabled={isBusy}>Save</button>
                    </form>
                  ) : (
                    <div className="rider-checklist-done">
                      <span className="missing">✕ Not found</span>
                      {line.customerChoice !== "skip" && (
                        <button type="button" disabled={isBusy} onClick={() => setReplacing(index)}>
                          I got a similar one
                        </button>
                      )}
                      <button type="button" disabled={isBusy} onClick={() => mark(index, null)}>Undo</button>
                    </div>
                  )}
                </div>
              )}

              {status === "replaced" && (
                <div className="rider-checklist-done">
                  <span className="replaced">⇄ {line.replacement}</span>
                  <button type="button" disabled={isBusy} onClick={() => mark(index, null)}>Undo</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {noneHere && (
        <div className="rider-nothing-found">
          <strong>Nothing from this list is at {stop.name}?</strong>
          <p>Check with the customer in chat first. You don’t need a receipt for this shop.</p>
          <button type="button" className="missing" disabled={skipping} onClick={skipShop}>
            {skipping
              ? "Saving…"
              : stopIndex === stops.length - 1
                ? "Nothing here — finish shopping"
                : `Nothing here — go to ${stops[stopIndex + 1].name}`}
          </button>
        </div>
      )}
      {noneFound && (
        <div className="rider-nothing-found">
          <strong>Nothing on the list is here?</strong>
          <p>
            Check with the customer in chat first. If they don’t want anything else, close the order. They get a
            full refund, and the grocery money HOKADA sent you is taken off your next payout.
          </p>
          <button type="button" className="missing" disabled={closing} onClick={closeNothingFound}>
            {closing ? "Closing…" : "Nothing found — close order"}
          </button>
        </div>
      )}
      {error && <p className="rider-checklist-error">{error}</p>}
      <p className="rider-checklist-note">
        Only pay for what you put in the basket. Whatever you don’t spend goes back to the customer as Hokada
        Change automatically.
      </p>
    </div>
  );
}

// Two-shop orders: which shop the rider is at, what's done, directions.
function ShopProgress({ delivery, stops, stopIndex }) {
  const stop = stops[stopIndex];
  const spentSoFar = spentAtStops(delivery);
  return (
    <div className="rider-shop-progress">
      <ol>
        {stops.map((entry, index) => (
          <li key={entry.name} className={index < stopIndex ? "done" : index === stopIndex ? "current" : ""}>
            <span>{index < stopIndex ? "✓" : index + 1}</span>
            {entry.name}
            {index < stopIndex && <small>{entry.skipped ? "nothing found" : formatNaira(entry.spent)}</small>}
          </li>
        ))}
      </ol>
      {stop && (
        <div className="rider-shop-now">
          <span>
            Shop {stopIndex + 1} of {stops.length}
          </span>
          <strong>{stop.name}</strong>
          <small>{stop.address}</small>
          {stopIndex > 0 && (
            <a className="rider-shop-directions" href={directionsUrl(stop.lat, stop.lng)} target="_blank" rel="noreferrer">
              Directions to {stop.name} →
            </a>
          )}
          {spentSoFar > 0 && (
            <small>
              Left to spend here: up to {formatNaira(Number(delivery.goods_budget) - spentSoFar)}
            </small>
          )}
        </div>
      )}
    </div>
  );
}

// Who pays at the shop: HOKADA sends the rider the grocery money first.
function GroceryMoneyNote({ delivery }) {
  if (delivery.goods_spent != null) return null;
  if (!delivery.rider_id) {
    return (
      <p className="rider-float-note">
        💸 HOKADA sends you the grocery money after you accept. You don’t pay with your own money.
      </p>
    );
  }
  if (delivery.float_sent != null) {
    return (
      <p className="rider-float-note sent">
        ✅ HOKADA sent you <strong>{formatNaira(delivery.float_sent)}</strong> for this shopping. Pay at the shop
        with it, then upload the receipt.
      </p>
    );
  }
  return (
    <p className="rider-float-note waiting">
      ⏳ HOKADA is sending <strong>{formatNaira(delivery.goods_budget)}</strong> to your bank account for this
      shopping. Wait for it before paying. Make sure your bank details are saved under My money.
    </p>
  );
}

// Receipt photo + total. Required before the groceries count as bought.
export function ReceiptCapture({ delivery, onSaved }) {
  const stops = errandStops(delivery);
  const stopIndex = stops ? currentStopIndex(delivery) : 0;
  const stop = stops?.[stopIndex];
  const left = stops ? linesLeftAtStop(delivery, stopIndex) : itemsLeftToCheck(delivery);
  const maxSpend = Number(delivery.goods_budget) - spentAtStops(delivery);
  const [file, setFile] = useState(null);
  const [total, setTotal] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    const spent = Number(total);
    if (!file) return setError("Take a clear photo of the receipt.");
    if (!Number.isFinite(spent) || spent <= 0) return setError("Enter the total on the receipt.");
    if (spent > maxSpend) {
      return setError("That is above what the customer paid for groceries. Ask them in chat what to remove.");
    }

    try {
      setSaving(true);
      const photo = await compressPhoto(file);

      const { path, token } = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(delivery.id)}/receipt-upload`,
        { method: "POST", body: JSON.stringify({ contentType: "image/jpeg" }) }
      );

      const { error: uploadError } = await riderSupabase.storage
        .from(RECEIPT_BUCKET)
        .uploadToSignedUrl(path, token, photo, { contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const { delivery: updated } = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(delivery.id)}/receipt`,
        { method: "POST", body: JSON.stringify({ path, goodsSpent: spent }) }
      );
      setFile(null);
      setTotal("");
      onSaved(updated);
    } catch (err) {
      setError(err.message || "Could not upload the receipt.");
    } finally {
      setSaving(false);
    }
  }

  const title = stop ? `Upload the ${stop.name} receipt` : "Upload the store receipt";
  // Nothing found at this shop: it's handled from the list above, no receipt.
  if (stops && nothingFoundAtStop(delivery, stopIndex)) return null;

  if (left > 0) {
    return (
      <div className="rider-receipt-capture rider-receipt-locked">
        <strong>
          <Receipt size={18} /> {title}
        </strong>
        <p>
          Mark every item on the list as found or not found first ({left} left). Then pay and upload the
          receipt.
        </p>
      </div>
    );
  }

  return (
    <div className="rider-receipt-capture">
      <strong>
        <Receipt size={18} /> {title}
      </strong>
      {stop && stopIndex < stops.length - 1 && (
        <p>After this receipt, you’ll go on to {stops[stopIndex + 1].name}.</p>
      )}
      <label className="rider-receipt-photo">
        <Camera size={18} />
        {file ? file.name : "Take photo of receipt"}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(event) => setFile(event.target.files?.[0] || null)}
          hidden
        />
      </label>
      <label className="rider-receipt-total">
        <span>Receipt total (₦)</span>
        <input
          type="number"
          inputMode="decimal"
          min="1"
          max={maxSpend}
          value={total}
          onChange={(event) => setTotal(event.target.value)}
          placeholder={`Max ${formatNaira(maxSpend)}`}
        />
      </label>
      {error && <p className="rider-receipt-error">{error}</p>}
      <button className="rider-pickup-button" onClick={submit} disabled={saving}>
        {saving ? "Uploading…" : "Save receipt"}
      </button>
    </div>
  );
}
