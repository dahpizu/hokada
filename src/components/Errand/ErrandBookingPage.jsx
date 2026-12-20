import { useEffect, useMemo, useState } from "react";
import { scrollToTop } from "../../lib/scrollToTop";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ChevronUp,
  X,
  MapPin,
  ShoppingBasket,
  Store,
  Wallet,
} from "lucide-react";
import GoogleAddressInput from "../GoogleAddressInput";
import { getDeliverTo } from "../../lib/savedAddresses";
import GroceryPicker from "./GroceryPicker";
import ErrandItemList from "./ErrandItemList";
import QuantityStepper from "./QuantityStepper";
import WalletPayToggle from "../WalletPayToggle";
import { walletSplit } from "../../lib/walletSplit";
import { customerApiRequest } from "../../lib/customerApi";
import {
  EXPRESS_FEE,
  MAX_GOODS_TOTAL,
  MIN_GOODS_TOTAL,
  PACKAGE_FEES,
  priceBasket,
} from "../../../shared/pricing.js";

const BAG_LABELS = { Small: "A few items", Medium: "Weekly shop", Large: "Big stock-up" };

const STEPS = [
  { title: "Supermarket", heading: "Which supermarket?", help: "Pick the store you want the rider to shop at." },
  { title: "What to buy", heading: "What should we buy?", help: "Add items from the price list. Prices are estimates." },
  { title: "Deliver to", heading: "Where should we deliver?", help: "Tell us where to bring your shopping." },
  { title: "Pay", heading: "Check and pay", help: "Confirm your order, then pay securely with Paystack." },
];

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

function normalizePhone(value) {
  const digits = value.replace(/\D/g, "");
  return digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
}

const EMPTY_ERRAND = {
  supermarketId: "",
  basket: [],
  dropoff: "",
  dropoffCoords: null,
  addressDetails: "",
  recipientName: "",
  recipientPhone: "",
  packageSize: "Medium",
  deliveryType: "Standard",
  notes: "",
};

export default function ErrandBookingPage({ onBack, onCreated, onPay, isPaying, wallet }) {
  const [step, setStep] = useState(0);
  const [errand, setErrand] = useState(() => {
    const home = getDeliverTo();
    return home ? { ...EMPTY_ERRAND, dropoff: home.address, dropoffCoords: home.coords } : EMPTY_ERRAND;
  });
  const [stores, setStores] = useState(null);
  const [storesError, setStoresError] = useState("");
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [listOpen, setListOpen] = useState(false);

  const update = (field, value) =>
    setErrand((previous) => ({
      ...previous,
      [field]: value,
      ...(field === "dropoff" ? { dropoffCoords: null } : {}),
    }));

  useEffect(() => {
    let active = true;
    customerApiRequest("/api/supermarkets")
      .then(({ supermarkets }) => active && setStores(supermarkets))
      .catch((error) => active && setStoresError(error.message));
    return () => {
      active = false;
    };
  }, []);

  // Each step starts at the top of the screen.
  useEffect(() => {
    scrollToTop();
  }, [step]);

  const { supermarketId, dropoffCoords, packageSize, deliveryType } = errand;

  useEffect(() => {
    let active = true;
    setQuote(null);
    setQuoteError("");
    if (!supermarketId || !dropoffCoords) return undefined;

    setQuoteLoading(true);
    customerApiRequest("/api/errand-quote", {
      method: "POST",
      body: JSON.stringify({
        supermarket_id: supermarketId,
        dropoff_lat: Number(dropoffCoords.lat),
        dropoff_lng: Number(dropoffCoords.lng),
        package_type: packageSize,
        delivery_type: deliveryType,
      }),
    })
      .then(({ pricing }) => active && setQuote(pricing))
      .catch((error) => active && setQuoteError(error.message))
      .finally(() => active && setQuoteLoading(false));

    return () => {
      active = false;
    };
  }, [supermarketId, dropoffCoords, packageSize, deliveryType]);

  const basketTotals = useMemo(() => priceBasket(errand.basket), [errand.basket]);
  const itemCount = errand.basket.reduce((sum, line) => sum + line.quantity, 0);
  const store = stores?.find((entry) => entry.id === supermarketId);
  const totalDue = quote ? quote.total + basketTotals.goodsTotal + basketTotals.serviceFee : null;
  const split = walletSplit(wallet, totalDue);
  const payNow = totalDue ? split.cardNaira : null;

  // The first problem that stops the customer leaving a given step.
  function problemForStep(index) {
    if (index === 0) return errand.supermarketId ? "" : "Choose a supermarket.";
    if (index === 1) {
      if (!errand.basket.length) return "Add at least one item to your list.";
      if (basketTotals.itemsTotal < MIN_GOODS_TOTAL) {
        return `The minimum grocery order is ${formatNaira(MIN_GOODS_TOTAL)}.`;
      }
      if (basketTotals.goodsTotal > MAX_GOODS_TOTAL) {
        return `The maximum grocery order is ${formatNaira(MAX_GOODS_TOTAL)}. Split it into two errands.`;
      }
      return "";
    }
    if (index === 2) {
      if (!errand.dropoffCoords) return "Choose your address from the search results.";
      if (!errand.recipientName.trim()) return "Enter who will receive the shopping.";
      if (!/^0[789]\d{9}$/.test(normalizePhone(errand.recipientPhone))) {
        return "Enter a valid Nigerian mobile number, e.g. 08012345678.";
      }
      return "";
    }
    if (!quote) return quoteError || "Wait for the delivery price to load.";
    return "";
  }

  function setLineQuantity(key, quantity) {
    setErrand((previous) => ({
      ...previous,
      basket:
        quantity <= 0
          ? previous.basket.filter((line) => line.key !== key)
          : previous.basket.map((line) => (line.key === key ? { ...line, quantity } : line)),
    }));
  }

  // Close the list sheet when it empties or the step changes.
  useEffect(() => {
    if (step !== 1 || errand.basket.length === 0) setListOpen(false);
  }, [step, errand.basket.length]);

  function goNext() {
    const problem = problemForStep(step);
    setFormError(problem);
    if (!problem) setStep((current) => current + 1);
  }

  function goBack() {
    setFormError("");
    if (step === 0) onBack();
    else setStep((current) => current - 1);
  }

  async function submit() {
    const problem = [0, 1, 2, 3].map(problemForStep).find(Boolean) || "";
    setFormError(problem);
    if (problem || submitting) return;

    try {
      setSubmitting(true);
      const { delivery } = await customerApiRequest("/api/errands", {
        method: "POST",
        body: JSON.stringify({
          supermarket_id: errand.supermarketId,
          items: errand.basket.map((line) =>
            line.itemId
              ? { itemId: line.itemId, quantity: line.quantity }
              : { name: line.name, unitPrice: line.unitPrice, quantity: line.quantity }
          ),
          dropoff_address: [errand.addressDetails.trim(), errand.dropoff.trim()]
            .filter(Boolean)
            .join(", ")
            .slice(0, 500),
          dropoff_lat: Number(errand.dropoffCoords.lat),
          dropoff_lng: Number(errand.dropoffCoords.lng),
          recipient_name: errand.recipientName.trim(),
          recipient_phone: errand.recipientPhone.trim(),
          package_type: errand.packageSize,
          delivery_type: errand.deliveryType,
          notes: errand.notes.trim() || null,
        }),
      });
      onCreated(delivery);
      await onPay(delivery.id);
    } catch (error) {
      setFormError(error.message || "Could not create your errand.");
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || isPaying;
  const current = STEPS[step];

  return (
    <div className="page errand-wizard">
      <div className="page-header">
        <button
          className="back-button"
          onClick={goBack}
          aria-label={step === 0 ? "Go back home" : "Previous step"}
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <span className="eyebrow">SHOPPING AND ERRANDS</span>
          <h1>{current.heading}</h1>
          <p>{current.help}</p>
        </div>
      </div>

      <ol className="wizard-steps" aria-label="Progress">
        {STEPS.map((entry, index) => (
          <li
            key={entry.title}
            className={index === step ? "current" : index < step ? "done" : ""}
            aria-current={index === step ? "step" : undefined}
          >
            <button
              type="button"
              onClick={() => index < step && setStep(index)}
              disabled={index >= step}
            >
              <span className="wizard-step-dot">
                {index < step ? <Check size={14} /> : index + 1}
              </span>
              <span className="wizard-step-label">{entry.title}</span>
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="simple-booking-card">
          {storesError && <p className="live-price-hint live-price-error">{storesError}</p>}
          {stores === null && !storesError && (
            <p className="simple-booking-help">Loading approved supermarkets…</p>
          )}
          {stores?.length === 0 && (
            <p className="simple-booking-help">
              No approved supermarkets are available yet. Please check back soon.
            </p>
          )}
          <div className="errand-store-list" role="radiogroup" aria-label="Supermarket">
            {stores?.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={supermarketId === entry.id}
                className={`errand-store ${supermarketId === entry.id ? "active" : ""}`}
                onClick={() => update("supermarketId", entry.id)}
              >
                <Store size={20} />
                <strong>{entry.name}</strong>
              </button>
            ))}
          </div>
          <p className="simple-booking-help">
            We send the rider to the branch closest to your address.
          </p>
        </section>
      )}

      {step === 1 && (
        <section className="simple-booking-card">
          <GroceryPicker
            basket={errand.basket}
            onChange={(basket) => setErrand((previous) => ({ ...previous, basket }))}
          />
        </section>
      )}

      {step === 2 && (
        <section className="simple-booking-card">
          <div className="simple-booking-field">
            <label htmlFor="errand-dropoff" className="errand-label">Delivery address</label>
            <GoogleAddressInput
              id="errand-dropoff"
              value={errand.dropoff}
              placeholder="Street, estate or landmark"
              confirmed={Boolean(errand.dropoffCoords)}
              onChange={(value) => update("dropoff", value)}
              onSelect={({ address, coords }) =>
                setErrand((previous) => ({ ...previous, dropoff: address, dropoffCoords: coords }))
              }
            />
          </div>

          <label className="simple-booking-field">
            <span>
              House no., flat or landmark <small className="optional-tag">Optional</small>
            </span>
            <input
              value={errand.addressDetails}
              onChange={(event) => update("addressDetails", event.target.value)}
              placeholder="e.g. Flat 3, blue gate, opposite the church"
              maxLength={120}
            />
          </label>

          <div className="simple-booking-fields-grid">
            <label className="simple-booking-field">
              <span>Recipient name</span>
              <input
                value={errand.recipientName}
                onChange={(event) => update("recipientName", event.target.value)}
                placeholder="Who will receive it?"
                autoComplete="name"
              />
            </label>
            <label className="simple-booking-field">
              <span>Recipient phone</span>
              <input
                value={errand.recipientPhone}
                onChange={(event) => update("recipientPhone", event.target.value)}
                placeholder="08012345678"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={14}
              />
            </label>
          </div>

          <div className="simple-booking-options">
            <label className="simple-booking-field">
              <span>Shopping size</span>
              <select value={packageSize} onChange={(event) => update("packageSize", event.target.value)}>
                {Object.keys(PACKAGE_FEES).map((size) => (
                  <option key={size} value={size}>
                    {BAG_LABELS[size]}
                    {PACKAGE_FEES[size] ? ` · +${formatNaira(PACKAGE_FEES[size])}` : " · included"}
                  </option>
                ))}
              </select>
            </label>

            <div className="simple-booking-field">
              <span>Delivery speed</span>
              <div className="simple-booking-speed" role="group" aria-label="Delivery speed">
                {["Standard", "Express"].map((speed) => (
                  <button
                    key={speed}
                    type="button"
                    className={deliveryType === speed ? "active" : ""}
                    onClick={() => update("deliveryType", speed)}
                    aria-pressed={deliveryType === speed}
                  >
                    {speed}
                    <small>{speed === "Standard" ? "Included" : `+${formatNaira(EXPRESS_FEE)}`}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <details className="simple-booking-notes">
            <summary>Add a note for the rider <span>Optional</span></summary>
            <textarea
              value={errand.notes}
              onChange={(event) => update("notes", event.target.value)}
              placeholder="Gate code, landmarks, preferred brands, substitutes…"
              rows="3"
            />
          </details>
        </section>
      )}

      {step === 3 && (
        <>
          <section className="review-card errand-review">
            <div className="errand-review-row">
              <Store size={18} />
              <div>
                <span>Supermarket</span>
                <strong>{store?.name}</strong>
                {quote && <small>Nearest branch: {quote.branch}</small>}
              </div>
              <button type="button" className="link-button" onClick={() => setStep(0)}>Change</button>
            </div>

            <div className="errand-review-row">
              <ShoppingBasket size={18} />
              <div>
                <span>Shopping list · {itemCount} {itemCount === 1 ? "item" : "items"}</span>
              </div>
              <button type="button" className="link-button" onClick={() => setStep(1)}>Edit</button>
            </div>
            <ErrandItemList items={errand.basket} />

            <div className="errand-review-row">
              <MapPin size={18} />
              <div>
                <span>Deliver to</span>
                <strong>
                  {[errand.addressDetails.trim(), errand.dropoff].filter(Boolean).join(", ")}
                </strong>
                <small>
                  {errand.recipientName} · {errand.recipientPhone} · {deliveryType}
                </small>
              </div>
              <button type="button" className="link-button" onClick={() => setStep(2)}>Change</button>
            </div>
          </section>

          <section className="live-price-card errand-price-card" aria-live="polite">
            <div className="errand-price-row">
              <span>Groceries (estimated prices)</span>
              <strong>{formatNaira(basketTotals.itemsTotal)}</strong>
            </div>
            <div className="errand-price-row">
              <span>Price-change cover (10%)</span>
              <strong>{formatNaira(basketTotals.buffer)}</strong>
            </div>
            <div className="errand-price-row">
              <span>Errand &amp; delivery fee</span>
              <strong>{quoteLoading ? "Calculating…" : quote ? formatNaira(quote.total) : "—"}</strong>
            </div>
            {basketTotals.serviceFee > 0 && (
              <div className="errand-price-row">
                <span>Service fee (3% of groceries)</span>
                <strong>{formatNaira(basketTotals.serviceFee)}</strong>
              </div>
            )}
            {totalDue > 0 && <WalletPayToggle wallet={wallet} amountNaira={totalDue} />}
            {split.usedNaira > 0 && (
              <div className="errand-price-row errand-price-change">
                <span>Paid from Hokada Change</span>
                <strong>−{formatNaira(split.usedNaira)}</strong>
              </div>
            )}
            <div className="errand-price-row errand-price-total">
              <span>{split.usedNaira > 0 ? "Total to pay by card" : "Total to pay"}</span>
              <strong>{totalDue ? formatNaira(payNow) : "—"}</strong>
            </div>

            {quote && !quoteLoading && (
              <div className="live-price-distance">
                <MapPin size={15} />
                {quote.distanceKm} km from the store{quote.estimated ? " (estimated)" : ""}
              </div>
            )}
            {quoteError && <p className="live-price-hint live-price-error">{quoteError}</p>}

            <p className="errand-change-note">
              <Wallet size={16} />
              <span>
                If the rider spends less than you paid for groceries, the difference goes
                straight into your <strong>Hokada Change</strong> wallet.
              </span>
            </p>
          </section>
        </>
      )}


      {step === 1 && listOpen && (
        <>
          <button
            type="button"
            className="basket-sheet-backdrop"
            aria-label="Close your list"
            onClick={() => setListOpen(false)}
          />
          <section className="basket-sheet" role="dialog" aria-label="Your list">
            <header>
              <div>
                <strong>Your list</strong>
                <span>
                  {itemCount} {itemCount === 1 ? "item" : "items"} · ~{formatNaira(basketTotals.itemsTotal)}
                </span>
              </div>
              <button type="button" onClick={() => setListOpen(false)} aria-label="Close your list">
                <X size={18} />
              </button>
            </header>
            <ul>
              {errand.basket.map((line) => (
                <li key={line.key}>
                  <div className="grocery-item-text">
                    <strong>{line.name}</strong>
                    <span>
                      {line.size && `${line.size} · `}
                      {formatNaira(line.unitPrice)} each
                      {!line.itemId && " (your estimate)"}
                    </span>
                  </div>
                  <QuantityStepper
                    quantity={line.quantity}
                    label={line.name}
                    onChange={(next) => setLineQuantity(line.key, next)}
                  />
                  <strong className="grocery-line-total">
                    {formatNaira(line.unitPrice * line.quantity)}
                  </strong>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <div className={`wizard-footer ${formError ? "has-error" : ""}`}>
        {formError && (
          <p className="errand-form-error wizard-footer-error" role="alert">
            {formError}
          </p>
        )}
        {step === 1 && (
          <button
            type="button"
            className="wizard-basket-button"
            onClick={() => errand.basket.length && setListOpen((open) => !open)}
            aria-expanded={listOpen}
            disabled={!errand.basket.length}
          >
            <span className="wizard-basket-icon" aria-hidden="true">
              🛒
              {itemCount > 0 && <span className="wizard-basket-badge">{itemCount}</span>}
            </span>
            <span className="wizard-basket-text">
              <small>{errand.basket.length ? "Your list" : "List is empty"}</small>
              <strong>~{formatNaira(basketTotals.itemsTotal)}</strong>
            </span>
            {errand.basket.length > 0 && <ChevronUp size={18} className="wizard-basket-chevron" />}
          </button>
        )}

        {step < 3 ? (
          <button className="primary-button wizard-next" onClick={goNext}>
            Next: {STEPS[step + 1].title}
            <ChevronRight size={19} />
          </button>
        ) : (
          <button className="primary-button wizard-next" onClick={submit} disabled={busy || !quote}>
            <ShoppingBasket size={19} />
            {busy
              ? "Opening secure checkout…"
              : totalDue
                ? payNow === 0
                  ? "Pay with Hokada Change"
                  : `Pay ${formatNaira(payNow)}`
                : "Pay & send rider"}
          </button>
        )}
      </div>
    </div>
  );
}
