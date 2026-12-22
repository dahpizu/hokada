import { useEffect, useMemo, useRef, useState } from "react";
import DiscountCode from "../DiscountCode";
import HokadaLoader from "../HokadaLoader";
import { scrollToTop } from "../../lib/scrollToTop";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ChevronUp,
  Clock,
  Gift,
  Search,
  User,
  Users,
  X,
  MapPin,
  ShoppingBasket,
  Store,
} from "lucide-react";
import GoogleAddressInput from "../GoogleAddressInput";
import { getDeliverTo } from "../../lib/savedAddresses";
import { newCartId, removeCart, saveCart } from "../../lib/savedCarts";
import GroceryPicker from "./GroceryPicker";
import ErrandItemList from "./ErrandItemList";
import QuantityStepper from "./QuantityStepper";
import { customerApiRequest } from "../../lib/customerApi";
import { addressProblem } from "../../../shared/addressCheck.js";
import { bagMoney, biggerSize, SHOPPING_SIZE_TEXT, SHOPPING_SIZES, suggestedShoppingSize } from "../../../shared/shoppingSize.js";
import {
  EXTRA_STOP_FEE,
  MAX_GOODS_TOTAL,
  MIN_GOODS_TOTAL,
  BAG_PRICE,
  PACKAGE_FEES,
  priceBasket,
} from "../../../shared/pricing.js";


const STEPS = [
  {
    title: "Where to buy",
    heading: "Where should we buy?",
    help: "Pick a supermarket, restaurant, bakery or pharmacy. Need things from two places? Pick both.",
  },
  { title: "What to buy", heading: "What should we buy?", help: "Add items from the price list. Prices are estimates." },
  { title: "Deliver to", heading: "Where should we deliver?", help: "For you, for someone else, or as a gift." },
  { title: "Pay", heading: "Check and pay", help: "Confirm your order, then pay securely with Paystack." },
];

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

function normalizePhone(value) {
  const digits = value.replace(/\D/g, "");
  return digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
}

const MAX_SHOPS = 2;

const EMPTY_ERRAND = {
  // In the order the customer picked them; each basket line has `shop`: its index here.
  supermarketIds: [],
  basket: [],
  dropoff: "",
  dropoffCoords: null,
  addressDetails: "",
  recipientName: "",
  recipientPhone: "",
  // "me", "someone" (send it as a package) or "gift" (a note and no prices).
  sendTo: "me",
  giftMessage: "",
  packageSize: "Small",
  deliveryType: "Standard",
  notes: "",
  adultConfirmed: false,
};

// "Order again": turn a past order's copy (from the server) into this page's draft.
function draftFromRepeat(repeat) {
  const lines = (repeat.lines || []).map((line, index) => {
    const itemKey = line.itemId ?? `custom-again-${index}`;
    return { ...line, itemKey, key: `s${line.shop ?? 0}:${itemKey}` };
  });
  return {
    ...EMPTY_ERRAND,
    supermarketIds: (repeat.supermarketIds || []).slice(0, MAX_SHOPS),
    basket: lines,
    dropoff: repeat.dropoff || "",
    dropoffCoords: repeat.dropoffCoords || null,
    recipientName: repeat.recipientName || "",
    recipientPhone: repeat.recipientPhone || "",
    packageSize: repeat.packageSize || "Small",
    notes: repeat.notes || "",
  };
}

const STORE_FILTERS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open now" },
  { id: "supermarket", label: "🛒 Supermarkets" },
  { id: "restaurant", label: "🍽️ Food" },
  { id: "bakery", label: "🎂 Cakes" },
  { id: "pharmacy", label: "💊 Pharmacy" },
];

const SEND_TO = [
  { id: "me", label: "For me", icon: User },
  { id: "someone", label: "Someone else", icon: Users },
  { id: "gift", label: "A gift", icon: Gift },
];

// Brand colours for a store's badge when it has no picture yet.
const BADGE_COLOURS = ["#f97316", "#14213d", "#0f766e", "#b91c1c", "#7c3aed", "#1d4ed8", "#a16207", "#be185d"];

function storeInitials(name) {
  const words = String(name || "").replace(/[^A-Za-z0-9\s]/g, "").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2)).toUpperCase();
}

export function StoreBadge({ store, size = "md" }) {
  const [failed, setFailed] = useState(false);
  const colour = BADGE_COLOURS[[...String(store.name)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % BADGE_COLOURS.length];
  return (
    <span className={`store-badge store-badge-${size}`} style={{ "--badge": colour }} aria-hidden="true">
      {store.imageUrl && !failed ? (
        <img src={store.imageUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <span>{storeInitials(store.name)}</span>
      )}
    </span>
  );
}

export default function ErrandBookingPage({ onBack, onCreated, onPay, onFindingRider, isPaying, repeat = null, ownerId = null }) {
  // A saved cart opens where the customer left it; a repeated order opens
  // on its list, ready to check and change.
  const savedCart = repeat?.cart || null;
  const [step, setStep] = useState(() =>
    savedCart ? Math.min(Number(savedCart.step) || 1, 2) : repeat?.supermarketIds?.length ? 1 : 0
  );
  const [cartId] = useState(() => savedCart?.id || newCartId());
  const ordered = useRef(false);
  const [errand, setErrand] = useState(() => {
    if (savedCart) return { ...EMPTY_ERRAND, ...savedCart.errand, adultConfirmed: false };
    if (repeat) return draftFromRepeat(repeat);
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
  const [activeShop, setActiveShop] = useState(0);
  const [discount, setDiscount] = useState({ code: "", amount: 0, label: null });
  const [storeQuery, setStoreQuery] = useState("");
  const [storeFilter, setStoreFilter] = useState("all");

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

  const { supermarketIds, dropoffCoords } = errand;
  // Shopping size follows the list: the customer can go bigger, never smaller.
  const minimumSize = useMemo(() => suggestedShoppingSize(errand.basket), [errand.basket]);
  const packageSize = biggerSize(errand.packageSize, minimumSize);
  const shopsKey = supermarketIds.join(",");

  useEffect(() => {
    let active = true;
    setQuote(null);
    setQuoteError("");
    if (!shopsKey || !dropoffCoords) return undefined;

    setQuoteLoading(true);
    customerApiRequest("/api/errand-quote", {
      method: "POST",
      body: JSON.stringify({
        supermarket_ids: shopsKey.split(","),
        dropoff_lat: Number(dropoffCoords.lat),
        dropoff_lng: Number(dropoffCoords.lng),
        package_type: packageSize,
        delivery_type: "Standard",
      }),
    })
      .then(({ pricing }) => active && setQuote(pricing))
      .catch((error) => active && setQuoteError(error.message))
      .finally(() => active && setQuoteLoading(false));

    return () => {
      active = false;
    };
  }, [shopsKey, dropoffCoords, packageSize]);

  const basketTotals = useMemo(() => priceBasket(errand.basket), [errand.basket]);
  const adultOrder = errand.basket.some((line) => line.adult);
  const itemCount = errand.basket.reduce((sum, line) => sum + line.quantity, 0);
  const chosenStores = supermarketIds.map((id) => stores?.find((entry) => entry.id === id)).filter(Boolean);
  const shopNames = chosenStores.map((entry) => entry.name);
  const visibleStores = useMemo(() => {
    const words = storeQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (stores || [])
      .filter((entry) => {
        if (storeFilter === "open" && !entry.open) return false;
        if (["supermarket", "restaurant", "bakery", "pharmacy"].includes(storeFilter) && (entry.kind || "supermarket") !== storeFilter) return false;
        const text = `${entry.name} ${entry.kind || ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      // Open places first; closed ones stay visible with their opening time.
      .sort((a, b) => Number(b.open !== false) - Number(a.open !== false));
  }, [stores, storeQuery, storeFilter]);
  const openCount = (stores || []).filter((entry) => entry.open !== false).length;
  const twoShops = supermarketIds.length > 1;

  // Keep the list as an unfinished cart (My orders → In my carts) until it
  // is ordered. An emptied list is removed.
  const cartShops = shopNames.join(" + ");
  useEffect(() => {
    if (!ownerId) return undefined;
    const timer = setTimeout(() => {
      if (ordered.current) return;
      if (errand.basket.length === 0) {
        removeCart(ownerId, cartId);
        return;
      }
      saveCart(ownerId, {
        id: cartId,
        step,
        errand,
        shops: cartShops || savedCart?.shops || "",
        itemCount,
        itemsTotal: basketTotals.itemsTotal,
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [ownerId, cartId, step, errand, cartShops, itemCount, basketTotals.itemsTotal, savedCart?.shops]);
  // The picker works with plain item keys; the basket keeps one key per shop.
  const shopBasket = errand.basket
    .filter((line) => (line.shop ?? 0) === activeShop)
    .map((line) => ({ ...line, key: line.itemKey ?? line.key }));

  // Tap to add a shop, tap again to remove it (and its items).
  function toggleShop(id) {
    setFormError("");
    setErrand((previous) => {
      const position = previous.supermarketIds.indexOf(id);
      if (position === -1) {
        if (previous.supermarketIds.length >= MAX_SHOPS) return previous;
        return { ...previous, supermarketIds: [...previous.supermarketIds, id] };
      }
      return {
        ...previous,
        supermarketIds: previous.supermarketIds.filter((entry) => entry !== id),
        basket: previous.basket
          .filter((line) => (line.shop ?? 0) !== position)
          .map((line) => ((line.shop ?? 0) > position ? { ...line, shop: line.shop - 1, key: `s${line.shop - 1}:${line.itemKey}` } : line)),
      };
    });
    setActiveShop(0);
  }

  // The picker edits one shop's list at a time.
  function setShopBasket(nextShopBasket) {
    setErrand((previous) => ({
      ...previous,
      basket: [
        ...previous.basket.filter((line) => (line.shop ?? 0) !== activeShop),
        ...nextShopBasket.map((line) => ({ ...line, shop: activeShop, itemKey: line.key, key: `s${activeShop}:${line.key}` })),
      ],
    }));
  }
  const bags = bagMoney(packageSize, BAG_PRICE);
  // Promo / friend's code or reward credit: off the fees only.
  const feesNaira = quote ? quote.total + basketTotals.serviceFee : 0;
  const discountOff = Math.min(Number(discount.amount || 0), Math.max(0, feesNaira - 100));
  const totalDue = quote
    ? quote.total + basketTotals.goodsTotal + bags.amount + basketTotals.serviceFee - discountOff
    : null;

  // The first problem that stops the customer leaving a given step.
  function problemForStep(index) {
    if (index === 0) {
      if (!errand.supermarketIds.length) return "Choose where to buy.";
      const closed = chosenStores.find((entry) => entry.open === false);
      return closed ? `${closed.name} is closed now (${closed.hoursLabel.replace("Closed · ", "")}). Pick a place that’s open.` : "";
    }
    if (index === 1) {
      if (!errand.basket.length) return "Add at least one item to your list.";
      const emptyShop = shopNames.findIndex((_name, shop) => !errand.basket.some((line) => (line.shop ?? 0) === shop));
      if (twoShops && emptyShop !== -1) {
        return `Add at least one item for ${shopNames[emptyShop]}, or go back and remove it.`;
      }
      if (basketTotals.itemsTotal < MIN_GOODS_TOTAL) {
        return `The minimum grocery order is ${formatNaira(MIN_GOODS_TOTAL)}.`;
      }
      if (basketTotals.goodsTotal > MAX_GOODS_TOTAL) {
        return `The maximum grocery order is ${formatNaira(MAX_GOODS_TOTAL)}. Split it into two errands.`;
      }
      return "";
    }
    if (index === 2) {
      if (!errand.dropoffCoords) return "Confirm your address: type it in full or pick a suggestion.";
      if (addressProblem(errand.dropoff)) return addressProblem(errand.dropoff);
      if (!errand.recipientName.trim()) {
        return errand.sendTo === "me" ? "Enter your name." : "Enter the name of the person receiving it.";
      }
      if (!/^0[789]\d{9}$/.test(normalizePhone(errand.recipientPhone))) {
        return "Enter a valid Nigerian mobile number, e.g. 08012345678.";
      }
      return "";
    }
    if (!quote) return quoteError || "Wait for the delivery price to load.";
    if (adultOrder && !errand.adultConfirmed) return "Your list has 18+ items. Tick the box to confirm you’re 18 or older.";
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
          supermarket_ids: errand.supermarketIds,
          items: errand.basket.map((line) =>
            line.itemId
              ? { itemId: line.itemId, quantity: line.quantity, shop: line.shop ?? 0 }
              : { name: line.name, unitPrice: line.unitPrice, quantity: line.quantity, shop: line.shop ?? 0 }
          ),
          dropoff_address: [errand.addressDetails.trim(), errand.dropoff.trim()]
            .filter(Boolean)
            .join(", ")
            .slice(0, 500),
          dropoff_lat: Number(errand.dropoffCoords.lat),
          dropoff_lng: Number(errand.dropoffCoords.lng),
          recipient_name: errand.recipientName.trim(),
          recipient_phone: errand.recipientPhone.trim(),
          package_type: packageSize,
          delivery_type: "Standard",
          notes: errand.notes.trim() || null,
          adult_confirmed: adultOrder ? errand.adultConfirmed : undefined,
          is_gift: errand.sendTo === "gift",
          gift_message: errand.sendTo === "gift" ? errand.giftMessage.trim() || undefined : undefined,
          discount_code: discount.code || undefined,
        }),
      });
      ordered.current = true;
      removeCart(ownerId, cartId);
      onCreated(delivery);
      // Riders see it now; the customer pays once one accepts.
      if (delivery.status === "awaiting_payment") await onPay(delivery.id);
      else await onFindingRider(delivery.id);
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
        <section className="simple-booking-card shop-finder">
          {repeat?.note && errand.basket.length > 0 && supermarketIds.length === 0 && (
            <p className="errand-repeat-note">{repeat.note.split(".")[0]}. Now pick where we should buy it.</p>
          )}
          <div className="shop-finder-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={storeQuery}
              onChange={(event) => setStoreQuery(event.target.value)}
              placeholder="Search shops, e.g. Jendol, Chicken Republic"
              aria-label="Search shops and restaurants"
            />
            {storeQuery && (
              <button type="button" onClick={() => setStoreQuery("")} aria-label="Clear search">
                <X size={16} />
              </button>
            )}
          </div>
          <div className="shop-finder-filters" role="group" aria-label="Filter places">
            {STORE_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={storeFilter === filter.id}
                className={storeFilter === filter.id ? "active" : ""}
                onClick={() => setStoreFilter(filter.id)}
              >
                {filter.label}
                {filter.id === "open" && stores ? <span>{openCount}</span> : null}
              </button>
            ))}
          </div>

          {chosenStores.length > 0 && (
            <div className="errand-picks" aria-label="Your picks">
              <span className="errand-picks-label">Your {chosenStores.length === 1 ? "pick" : "picks"}</span>
              {chosenStores.map((entry, position) => (
                <span key={entry.id} className="errand-pick">
                  {twoShops && <b>{position + 1}</b>}
                  {entry.name}
                  <button type="button" onClick={() => toggleShop(entry.id)} aria-label={`Remove ${entry.name}`}>
                    <X size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {storesError && <p className="live-price-hint live-price-error">{storesError}</p>}
          {stores === null && !storesError && <HokadaLoader compact message="Loading shops…" />}
          {stores?.length === 0 && (
            <p className="simple-booking-help">No shops are available yet. Please check back soon.</p>
          )}
          {stores?.length > 0 && visibleStores.length === 0 && (
            <p className="shop-finder-empty">No place matches “{storeQuery.trim() || "this filter"}”. Try another name.</p>
          )}

          <div className="errand-store-list" role="group" aria-label="Shops">
            {visibleStores.map((entry, index) => {
              const position = supermarketIds.indexOf(entry.id);
              const chosen = position !== -1;
              const closed = entry.open === false;
              const full = !chosen && supermarketIds.length >= MAX_SHOPS;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={chosen}
                  disabled={closed && !chosen}
                  className={`errand-store ${chosen ? "active" : ""} ${closed ? "closed" : ""} ${full ? "full" : ""}`}
                  style={{ "--i": Math.min(index, 12) }}
                  onClick={() =>
                    full
                      ? setFormError(`You can pick ${MAX_SHOPS} places. Remove one of your picks at the top (✕) to choose ${entry.name}.`)
                      : toggleShop(entry.id)
                  }
                >
                  <StoreBadge store={entry} />
                  <span className="errand-store-text">
                    <strong>{entry.name}</strong>
                    {entry.hoursLabel && (
                      <small className={closed ? "is-closed" : entry.closingSoon ? "is-soon" : "is-open"}>
                        <Clock size={12} aria-hidden="true" /> {entry.hoursLabel}
                      </small>
                    )}
                  </span>
                  {chosen && (
                    <span className="errand-store-tick" aria-hidden="true">
                      {twoShops ? position + 1 : <Check size={14} />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {supermarketIds.length === 1 && (
            <p className="errand-two-shops-hint">
              Need things from another place too? Tap a second one. One rider gets both, for{" "}
              {formatNaira(EXTRA_STOP_FEE)} extra.
            </p>
          )}
          {twoShops && (
            <p className="errand-two-shops-hint chosen">
              ✓ One rider buys from both and brings everything together ({formatNaira(EXTRA_STOP_FEE)} extra for the
              second place). To change one, tap ✕ on it at the top.
            </p>
          )}
          <p className="simple-booking-help">
            We send the rider to the branch closest to your address. Late at night only 24-hour places take orders.
          </p>
        </section>
      )}

      {step === 1 && (
        <section className="simple-booking-card">
          {repeat && repeat.note !== "" && (
            <p className="errand-repeat-note">
              {savedCart
                ? "Here’s the cart you started. Prices are checked again before you order."
                : repeat.note || "Your last list is added with today’s prices. Change anything before you pay."}
              {repeat.missing > 0 &&
                ` ${repeat.missing} ${repeat.missing === 1 ? "item is" : "items are"} no longer on the price list.`}
            </p>
          )}
          <div className="errand-buying-from">
            <span>
              Buying from <strong>{shopNames.join(" + ") || "…"}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setFormError("");
                setStep(0);
              }}
            >
              <Store size={15} aria-hidden="true" /> Change
            </button>
          </div>
          {twoShops && (
            <div className="errand-shop-tabs" role="tablist" aria-label="Which shop's list">
              {shopNames.map((name, shop) => {
                const count = errand.basket.filter((line) => (line.shop ?? 0) === shop).length;
                return (
                  <button
                    key={name}
                    type="button"
                    role="tab"
                    aria-selected={activeShop === shop}
                    className={activeShop === shop ? "active" : ""}
                    onClick={() => setActiveShop(shop)}
                  >
                    <span>Shop {shop + 1}</span>
                    <strong>{name}</strong>
                    <small>{count ? `${count} ${count === 1 ? "item" : "items"}` : "Nothing yet"}</small>
                  </button>
                );
              })}
            </div>
          )}
          {twoShops && (
            <p className="errand-shop-tabs-help">
              Adding to the <strong>{shopNames[activeShop]}</strong> list. Switch above to add things from the other shop.
            </p>
          )}
          <GroceryPicker
            key={activeShop}
            basket={shopBasket}
            onChange={setShopBasket}
            storeKind={chosenStores[activeShop]?.kind || "supermarket"}
            storeName={chosenStores[activeShop]?.name || ""}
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
              placeholder="e.g. 12 Adeola Street, Ikotun"
              confirmed={Boolean(errand.dropoffCoords)}
              onChange={(value) => update("dropoff", value)}
              onSelect={({ address, coords }) =>
                setErrand((previous) => ({ ...previous, dropoff: address, dropoffCoords: coords }))
              }
            />
          </div>

          <label className="simple-booking-field">
            <span>
              Flat, gate or landmark <small className="optional-tag">Optional</small>
            </span>
            <input
              value={errand.addressDetails}
              onChange={(event) => update("addressDetails", event.target.value)}
              placeholder="e.g. Flat 3, blue gate, opposite the church"
              maxLength={120}
            />
          </label>

          <div className="send-to" role="radiogroup" aria-label="Who is it for?">
            {SEND_TO.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={errand.sendTo === option.id}
                  className={errand.sendTo === option.id ? "active" : ""}
                  onClick={() => update("sendTo", option.id)}
                >
                  <Icon size={18} aria-hidden="true" />
                  {option.label}
                </button>
              );
            })}
          </div>
          {errand.sendTo !== "me" && (
            <p className="send-to-help">
              {errand.sendTo === "gift"
                ? "🎁 We deliver it as a gift: the rider hands over your note, and the receiver never sees prices or the receipt."
                : "📦 We deliver it to them. Put their address above and their name and phone below."}
            </p>
          )}

          <div className="simple-booking-fields-grid">
            <label className="simple-booking-field">
              <span>{errand.sendTo === "me" ? "Your name" : "Their name"}</span>
              <input
                value={errand.recipientName}
                onChange={(event) => update("recipientName", event.target.value)}
                placeholder={errand.sendTo === "me" ? "Your name" : "Who will receive it?"}
                autoComplete={errand.sendTo === "me" ? "name" : "off"}
              />
            </label>
            <label className="simple-booking-field">
              <span>{errand.sendTo === "me" ? "Your phone" : "Their phone"}</span>
              <input
                value={errand.recipientPhone}
                onChange={(event) => update("recipientPhone", event.target.value)}
                placeholder="08012345678"
                type="tel"
                inputMode="tel"
                autoComplete={errand.sendTo === "me" ? "tel" : "off"}
                maxLength={14}
              />
            </label>
          </div>

          {errand.sendTo === "gift" && (
            <label className="simple-booking-field gift-note">
              <span>
                Gift note <small className="optional-tag">Optional</small>
              </span>
              <textarea
                value={errand.giftMessage}
                onChange={(event) => update("giftMessage", event.target.value)}
                placeholder="e.g. Happy birthday Mummy! Love, Tobi 💛"
                rows="2"
                maxLength={300}
              />
              <small className="gift-note-count">{errand.giftMessage.length}/300</small>
            </label>
          )}

          <div className="simple-booking-options">
            <label className="simple-booking-field">
              <span>Shopping size</span>
              <select value={packageSize} onChange={(event) => update("packageSize", event.target.value)}>
                {SHOPPING_SIZES.map((size) => {
                  const tooSmall = biggerSize(size, minimumSize) !== size;
                  return (
                    <option key={size} value={size} disabled={tooSmall}>
                      {SHOPPING_SIZE_TEXT[size].label}
                      {PACKAGE_FEES[size] ? ` · +${formatNaira(PACKAGE_FEES[size])}` : " · included"}
                      {tooSmall ? " (list too big)" : ""}
                    </option>
                  );
                })}
              </select>
              <small className="simple-booking-size-hint">
                {SHOPPING_SIZE_TEXT[packageSize].hint}
                {minimumSize !== "Small" && packageSize === minimumSize ? " · picked from your list" : ""}
              </small>
            </label>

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
                <span>{twoShops ? "Supermarkets" : "Supermarket"}</span>
                <strong>{shopNames.join(" + ")}</strong>
                {quote && <small>{twoShops ? `Rider's route: ${quote.branch} → you` : `Nearest branch: ${quote.branch}`}</small>}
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
            <ErrandItemList items={errand.basket} shopNames={twoShops ? shopNames : null} shopField="shop" />

            <div className="errand-review-row">
              <MapPin size={18} />
              <div>
                <span>Deliver to</span>
                <strong>
                  {[errand.addressDetails.trim(), errand.dropoff].filter(Boolean).join(", ")}
                </strong>
                <small>
                  {errand.sendTo === "gift" ? "🎁 Gift for " : errand.sendTo === "someone" ? "For " : ""}
                  {errand.recipientName} · {errand.recipientPhone}
                </small>
                {errand.sendTo === "gift" && errand.giftMessage.trim() && (
                  <small className="errand-gift-preview">“{errand.giftMessage.trim()}”</small>
                )}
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
            {bags.amount > 0 && (
              <div className="errand-price-row">
                <span>
                  Shopping bags (up to {bags.bags})
                  <small className="errand-price-note">Unused bag money comes back as Hokada Change</small>
                </span>
                <strong>{formatNaira(bags.amount)}</strong>
              </div>
            )}
            <div className="errand-price-row">
              <span>Errand &amp; delivery fee</span>
              <strong>{quoteLoading ? "Calculating…" : quote ? formatNaira(quote.total) : "—"}</strong>
            </div>
            {quote?.extraStopFee > 0 && (
              <div className="errand-price-row errand-price-sub">
                <span>Includes second shop</span>
                <strong>{formatNaira(quote.extraStopFee)}</strong>
              </div>
            )}
            {basketTotals.serviceFee > 0 && (
              <div className="errand-price-row">
                <span>Service fee (3% of groceries)</span>
                <strong>{formatNaira(basketTotals.serviceFee)}</strong>
              </div>
            )}
            {discountOff > 0 && (
              <div className="errand-price-row errand-price-change">
                <span>{discount.label || "Discount"}</span>
                <strong>−{formatNaira(discountOff)}</strong>
              </div>
            )}
            {adultOrder && (
              <label className="errand-adult-check">
                <input
                  type="checkbox"
                  checked={errand.adultConfirmed}
                  onChange={(event) => update("adultConfirmed", event.target.checked)}
                />
                <span>
                  🔞 I’m 18 or older. The rider will check that whoever receives the order is an adult, and won’t hand over
                  18+ items otherwise.
                </span>
              </label>
            )}
            {quote && <DiscountCode feeNaira={feesNaira} value={discount} onChange={setDiscount} />}
            <div className="errand-price-row errand-price-total">
              <span>Total</span>
              <strong>{totalDue ? formatNaira(totalDue) : "—"}</strong>
            </div>
            <p className="errand-pay-later">
              <strong>You don’t pay yet.</strong> We find your rider first. When one accepts, you pay and they go
              shopping. If no rider is free, you pay nothing.
            </p>

            {quote && !quoteLoading && (
              <div className="live-price-distance">
                <MapPin size={15} />
                {quote.distanceKm} km {twoShops ? "for the whole route" : "from the store"}
                {quote.estimated ? " (estimated)" : ""}
              </div>
            )}
            {quoteError && <p className="live-price-hint live-price-error">{quoteError}</p>}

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
                      {twoShops && `${shopNames[line.shop ?? 0]} · `}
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
              <small className={errand.basket.length && basketTotals.itemsTotal < MIN_GOODS_TOTAL ? "wizard-basket-min" : ""}>
                {!errand.basket.length
                  ? `List is empty · min ${formatNaira(MIN_GOODS_TOTAL)}`
                  : basketTotals.itemsTotal < MIN_GOODS_TOTAL
                    ? `Add ${formatNaira(MIN_GOODS_TOTAL - basketTotals.itemsTotal)} more (min ${formatNaira(MIN_GOODS_TOTAL)})`
                    : "Your list"}
              </small>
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
            {busy ? "Sending to riders…" : "Find my rider"}
          </button>
        )}
      </div>
    </div>
  );
}
