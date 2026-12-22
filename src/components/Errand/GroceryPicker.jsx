import { useEffect, useMemo, useRef, useState } from "react";
import HokadaLoader from "../HokadaLoader";
import { ChevronLeft, Plus, Search, X } from "lucide-react";
import Stepper from "./QuantityStepper";
import { customerApiRequest } from "../../lib/customerApi";
import {
  MAX_BASKET_LINES,
  MAX_CUSTOM_ITEM_PRICE,
  MAX_ITEM_QUANTITY,
  MIN_CUSTOM_ITEM_PRICE,
} from "../../../shared/pricing.js";
import { productEmoji } from "../../../shared/productIcon.js";
import { groupCategories } from "../../../shared/groceryGroups.js";
import { isAdultCategory, looksAdultName } from "../../../shared/adultItems.js";

const CATEGORY_ICONS = {
  Combos: "🍳",
  "Wines & spirits": "🍷",
  "Beer & bitters": "🍺",
  "Tobacco & lighters": "🔥",
  "Hair care": "💇🏾‍♀️",
  "Rice & grains": "🍚",
  "Beans, garri & flour": "🫘",
  "Pasta & noodles": "🍝",
  "Cooking oil": "🫗",
  "Tomato paste & soup ingredients": "🍅",
  "Seasoning & spices": "🧂",
  "Sugar & baking": "🧁",
  "Milk & dairy": "🥛",
  "Tea, coffee & chocolate drinks": "☕",
  "Breakfast cereals": "🥣",
  "Soft drinks & juice": "🥤",
  Water: "💧",
  "Biscuits & cookies": "🍪",
  "Chocolates & sweets": "🍫",
  "Crisps, nuts & snacks": "🥜",
  "Ice cream & frozen treats": "🍦",
  "Bread & bakery": "🍞",
  "Eggs, meat & fish": "🍗",
  "Canned food": "🥫",
  "Fruits & vegetables": "🥬",
  "Spreads & sauces": "🍯",
  "Baby care": "🍼",
  "Personal care": "🧴",
  "Household & cleaning": "🧽",
  "Paper & kitchen": "🧻",
};

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

// Groups price-list rows into products with their sizes:
// "Mama Gold Rice" → [5kg, 10kg, 25kg, 50kg].
function groupProducts(items) {
  const products = new Map();
  for (const item of items) {
    const key = `${item.category}::${item.name}`;
    if (!products.has(key)) {
      products.set(key, { key, name: item.name, category: item.category, sizes: [], imageUrl: null });
    }
    const product = products.get(key);
    product.sizes.push(item);
    if (!product.imageUrl && item.image_url) product.imageUrl = item.image_url;
  }
  return [...products.values()];
}

// basket: [{ key, itemId, name, size, unitPrice, quantity }]
// itemId is null for items the customer adds with their own price estimate.
// A product photo when there is one; otherwise a matching emoji.
export function ProductPicture({ name, category, imageUrl, size = "md" }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`product-picture product-picture-${size}`} aria-hidden="true">
      {imageUrl && !failed ? (
        <img src={imageUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <span className="product-picture-emoji">{productEmoji(name, category)}</span>
      )}
    </span>
  );
}

// storeKind: "supermarket" shows the price list; a restaurant or bakery has
// its own menu, so the customer types what they want with a price guess.
// Popular things to tap instead of typing (restaurants, cake shops and
// pharmacies have their own menus, so there's no fixed price list).
const MENU_IDEAS = {
  restaurant: ["Jollof rice and chicken", "Fried rice and chicken", "Amala, ewedu and meat", "Shawarma", "Burger meal", "Small chops", "Pounded yam and egusi", "Chicken and chips"],
  bakery: ["Birthday cake, 8 inch", "Cupcakes, 6 pieces", "Meat pie", "Doughnuts, 6 pieces", "Sausage roll", "Bread loaf", "Chin chin, 1 pack", "Red velvet cake"],
  pharmacy: ["Paracetamol, 1 pack", "Vitamin C", "Plasters", "ORS sachets", "Hand sanitiser", "Thermometer", "Cough syrup", "Antiseptic liquid"],
};

export default function GroceryPicker({ basket, onChange, storeKind = "supermarket", storeName = "" }) {
  const menuOnly = storeKind !== "supermarket";
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(null);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customError, setCustomError] = useState("");
  const priceRef = useRef(null);

  useEffect(() => {
    if (menuOnly) return undefined;
    let active = true;
    customerApiRequest("/api/grocery-items")
      .then(({ items: list }) => active && setItems(list))
      .catch((error) => active && setLoadError(error.message));
    return () => {
      active = false;
    };
  }, [menuOnly]);

  const categories = useMemo(() => {
    const counts = new Map();
    for (const item of items || []) {
      const entry = counts.get(item.category) || { name: item.category, products: new Set(), inBasket: 0 };
      entry.products.add(item.name);
      counts.set(item.category, entry);
    }
    for (const line of basket) {
      const item = items?.find((row) => row.id === line.itemId);
      if (item) counts.get(item.category).inBasket += line.quantity;
    }
    return [...counts.values()];
  }, [items, basket]);

  const searching = query.trim().length > 0;

  const products = useMemo(() => {
    if (!items) return [];
    if (searching) {
      const words = query.trim().toLowerCase().split(/\s+/);
      return groupProducts(
        items.filter((item) => {
          const text = `${item.name} ${item.size} ${item.category}`.toLowerCase();
          return words.every((word) => text.includes(word));
        })
      );
    }
    return category ? groupProducts(items.filter((item) => item.category === category)) : [];
  }, [items, query, searching, category]);

  const quantityOf = (itemId) => basket.find((line) => line.itemId === itemId)?.quantity || 0;
  const isFull = basket.length >= MAX_BASKET_LINES;

  function setQuantity(key, quantity) {
    onChange(
      quantity <= 0
        ? basket.filter((line) => line.key !== key)
        : basket.map((line) =>
            line.key === key ? { ...line, quantity: Math.min(quantity, MAX_ITEM_QUANTITY) } : line
          )
    );
  }

  function addCatalogItem(item) {
    if (isFull) return;
    onChange([
      ...basket,
      {
        key: item.id,
        itemId: item.id,
        name: item.name,
        size: item.size,
        unitPrice: item.estimated_price,
        quantity: 1,
        ...(isAdultCategory(item.category) ? { adult: true } : {}),
      },
    ]);
  }

  function addCustomItem(event) {
    event.preventDefault();
    const name = customName.trim();
    const price = Math.round(Number(customPrice));
    if (name.length < 2) return setCustomError("Type the item name.");
    if (!Number.isFinite(price) || price < MIN_CUSTOM_ITEM_PRICE || price > MAX_CUSTOM_ITEM_PRICE) {
      return setCustomError(
        `Enter your best price guess between ${formatNaira(MIN_CUSTOM_ITEM_PRICE)} and ${formatNaira(MAX_CUSTOM_ITEM_PRICE)}.`
      );
    }
    if (isFull) return setCustomError(`You can add up to ${MAX_BASKET_LINES} different items.`);

    onChange([
      ...basket,
      {
        key: `custom-${Date.now()}`,
        itemId: null,
        name,
        size: "",
        unitPrice: price,
        quantity: 1,
        ...(looksAdultName(name) ? { adult: true } : {}),
      },
    ]);
    setCustomName("");
    setCustomPrice("");
    setCustomError("");
  }

  const showCategoryGrid = !searching && !category;

  if (menuOnly) {
    return (
      <div className="grocery-picker menu-picker">
        <div className="menu-picker-intro">
          <span aria-hidden="true">{storeKind === "bakery" ? "🎂" : storeKind === "pharmacy" ? "💊" : "🍽️"}</span>
          <p>
            Tap an idea or type what you want from <strong>{storeName || "the menu"}</strong>, with roughly what it
            costs. The rider buys it at the counter and you only pay the real price. Any change goes to your Hokada
            Change.
            {storeKind === "pharmacy" && " Over-the-counter medicines and health items only: the rider can’t buy medicine that needs a prescription."}
          </p>
        </div>
        <div className="menu-ideas" role="group" aria-label="Ideas">
          {(MENU_IDEAS[storeKind] || MENU_IDEAS.restaurant).map((idea) => (
            <button
              key={idea}
              type="button"
              className={customName === idea ? "active" : ""}
              onClick={() => {
                setCustomName(idea);
                setCustomError("");
                priceRef.current?.focus();
              }}
            >
              {idea}
            </button>
          ))}
        </div>
        {basket.length > 0 && (
          <ul className="menu-picker-lines">
            {basket.map((line) => (
              <li key={line.key}>
                <span className="menu-picker-name">{line.name}</span>
                <span className="grocery-price">~{formatNaira(line.unitPrice)}</span>
                <Stepper quantity={line.quantity} label={line.name} onChange={(next) => setQuantity(line.key, next)} />
              </li>
            ))}
          </ul>
        )}
        <form className="grocery-custom" onSubmit={addCustomItem}>
          <span className="grocery-section-title">Add to your order</span>
          <div className="grocery-custom-row">
            <input
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              placeholder={
                storeKind === "bakery"
                  ? "e.g. Red velvet cake, 8 inch"
                  : storeKind === "pharmacy"
                    ? "e.g. Panadol Extra, 1 pack"
                    : "e.g. Refuel meal with extra chicken"
              }
              maxLength={80}
              aria-label="What to buy"
            />
            <input
              value={customPrice}
              onChange={(event) => setCustomPrice(event.target.value)}
              ref={priceRef}
              placeholder="Price ₦"
              type="number"
              inputMode="numeric"
              min={MIN_CUSTOM_ITEM_PRICE}
              max={MAX_CUSTOM_ITEM_PRICE}
              aria-label="Estimated price in naira"
            />
            <button type="submit" className="grocery-add">
              <Plus size={16} /> Add
            </button>
          </div>
          {customError && <p className="live-price-hint live-price-error">{customError}</p>}
        </form>
        {storeKind === "restaurant" && (
          <p className="menu-pickup-tip">
            Already ordered and paid at the restaurant? Go back home and use <strong>Delivery</strong>: the rider just
            picks it up and brings it to you.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="grocery-picker">
      <div className="grocery-search">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search all groceries, e.g. Mama Gold, Peak"
          aria-label="Search groceries"
        />
        {searching && (
          <button type="button" className="grocery-search-clear" onClick={() => setQuery("")} aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </div>

      {loadError && <p className="live-price-hint live-price-error">{loadError}</p>}
      {items === null && !loadError && <HokadaLoader compact message="Loading the price list…" />}

      {showCategoryGrid && items && (
        <>
          {groupCategories(categories).map((group) => (
          <div key={group.name} className="grocery-group">
          <span className="grocery-section-title grocery-group-title">
            <span aria-hidden="true">{group.emoji}</span> {group.name}
          </span>
          {group.adult && <p className="grocery-adult-note">For adults only. You’ll confirm you’re 18 or older, and the rider checks at the door.</p>}
          <div className="grocery-category-grid">
            {group.entries.map((entry) => (
              <button
                key={entry.name}
                type="button"
                className="grocery-category-tile"
                onClick={() => setCategory(entry.name)}
              >
                <span className="grocery-category-emoji" aria-hidden="true">
                  {CATEGORY_ICONS[entry.name] || "🛍️"}
                </span>
                <strong>{entry.name}</strong>
                <small>{entry.products.size} products</small>
                {entry.inBasket > 0 && <span className="grocery-category-count">{entry.inBasket}</span>}
              </button>
            ))}
          </div>
          </div>
          ))}
        </>
      )}

      {!showCategoryGrid && (
        <>
          <div className="grocery-section-bar">
            {searching ? (
              <span className="grocery-section-title">
                {products.length} {products.length === 1 ? "result" : "results"} for “{query.trim()}”
              </span>
            ) : (
              <>
                <button type="button" className="grocery-back" onClick={() => setCategory(null)}>
                  <ChevronLeft size={17} /> All categories
                </button>
                <span className="grocery-section-title">
                  {CATEGORY_ICONS[category]} {category}
                </span>
              </>
            )}
          </div>

          <div className="grocery-products">
            {products.map((product) => (
              <article key={product.key} className="grocery-product">
                <header>
                  <ProductPicture name={product.name} category={product.category} imageUrl={product.imageUrl} />
                  <div className="grocery-product-title">
                    <strong>{product.name}</strong>
                    {searching && <small>{product.category}</small>}
                  </div>
                </header>
                <ul>
                  {product.sizes.map((item) => {
                    const quantity = quantityOf(item.id);
                    return (
                      <li key={item.id} className={quantity ? "in-basket" : ""}>
                        <span className="grocery-size">{item.size || "Standard"}</span>
                        <span className="grocery-price">~{formatNaira(item.estimated_price)}</span>
                        {quantity ? (
                          <Stepper
                            quantity={quantity}
                            label={`${item.name} ${item.size}`}
                            onChange={(next) => setQuantity(item.id, next)}
                          />
                        ) : (
                          <button
                            type="button"
                            className="grocery-add"
                            onClick={() => addCatalogItem(item)}
                            disabled={isFull}
                            aria-label={`Add ${item.name} ${item.size}`}
                          >
                            <Plus size={16} /> Add
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </article>
            ))}
            {products.length === 0 && (
              <p className="grocery-empty">Not on our list? Add it yourself below.</p>
            )}
          </div>
        </>
      )}

      <form className="grocery-custom" onSubmit={addCustomItem}>
        <span className="grocery-section-title">Can’t find it? Add your own item</span>
        <div className="grocery-custom-row">
          <input
            value={customName}
            onChange={(event) => setCustomName(event.target.value)}
            placeholder="Item and size, e.g. Ofada rice 2kg"
            maxLength={80}
            aria-label="Item name"
          />
          <input
            value={customPrice}
            onChange={(event) => setCustomPrice(event.target.value)}
            placeholder="Price ₦"
            type="number"
            inputMode="numeric"
            min={MIN_CUSTOM_ITEM_PRICE}
            max={MAX_CUSTOM_ITEM_PRICE}
            aria-label="Estimated price in naira"
          />
          <button type="submit" className="grocery-add">
            <Plus size={16} /> Add
          </button>
        </div>
        {customError && <p className="live-price-hint live-price-error">{customError}</p>}
      </form>

      <p className="grocery-price-note">
        Prices are estimates from Lagos supermarkets and online stores. The rider pays the real
        shelf price, and any change goes to your Hokada Change wallet.
      </p>
    </div>
  );
}
