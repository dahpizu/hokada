import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { customerApiRequest } from "../lib/customerApi";
import { isAdultCategory } from "../../shared/adultItems.js";
import { StoreBadge } from "./Errand/ErrandBookingPage";

const KIND_LABEL = {
  supermarket: "Supermarket",
  restaurant: "Restaurant",
  bakery: "Cakes & bakery",
  pharmacy: "Pharmacy",
};
const MAX_STORES = 5;
const MAX_ITEMS = 8;

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

// Every word typed must appear somewhere in the text ("indomie chick" finds
// "Indomie Chicken Noodles").
function matches(text, words) {
  const haystack = String(text || "").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

// Home-page search across shops, restaurants and the price list. Picking a
// shop opens shopping with it chosen; picking an item adds it to a new list.
export default function HomeSearch({ onPickStore, onPickItem }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [stores, setStores] = useState(null);
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const loading = useRef(false);
  const boxRef = useRef(null);

  // Loaded the first time the customer uses the search.
  function loadOnce() {
    if (loading.current) return;
    loading.current = true;
    Promise.all([customerApiRequest("/api/supermarkets"), customerApiRequest("/api/grocery-items")])
      .then(([storeData, itemData]) => {
        setStores(storeData.supermarkets || []);
        setItems(itemData.items || []);
      })
      .catch((loadError) => {
        loading.current = false;
        setError(loadError.message || "Search isn't available right now.");
      });
  }

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const words = useMemo(
    () => query.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [query]
  );
  const storeHits = useMemo(() => {
    if (!stores || words.length === 0) return [];
    return stores
      .filter((store) => matches(`${store.name} ${KIND_LABEL[store.kind] || ""} ${store.kind}`, words))
      .slice(0, MAX_STORES);
  }, [stores, words]);
  const itemHits = useMemo(() => {
    if (!items || words.length === 0) return [];
    return items
      .filter((item) => matches(`${item.name} ${item.size || ""} ${item.category || ""}`, words))
      .slice(0, MAX_ITEMS);
  }, [items, words]);

  const ready = stores && items;
  const showPanel = open && words.length > 0;

  return (
    <div className="home-search" ref={boxRef}>
      <label className="home-search-field">
        <Search size={19} aria-hidden="true" />
        <input
          type="search"
          value={query}
          placeholder="Search shops, restaurants or items"
          aria-label="Search shops, restaurants or items"
          enterKeyHint="search"
          onFocus={() => {
            setOpen(true);
            loadOnce();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            loadOnce();
          }}
        />
        {query && (
          <button
            type="button"
            className="home-search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setOpen(false);
            }}
          >
            <X size={16} />
          </button>
        )}
      </label>

      {showPanel && (
        <div className="home-search-panel" role="listbox" aria-label="Search results">
          {error && <p className="home-search-note">{error}</p>}
          {!error && !ready && <p className="home-search-note">Searching…</p>}
          {ready && storeHits.length === 0 && itemHits.length === 0 && (
            <p className="home-search-note">
              Nothing matches “{query.trim()}”. Open Shopping and add it as your own item; the rider will find it.
            </p>
          )}

          {storeHits.length > 0 && (
            <>
              <h3>Shops & restaurants</h3>
              {storeHits.map((store) => (
                <button
                  key={store.id}
                  type="button"
                  role="option"
                  className="home-search-row"
                  onClick={() => onPickStore(store)}
                >
                  <StoreBadge store={store} size="sm" />
                  <span>
                    <strong>{store.name}</strong>
                    <small>
                      {KIND_LABEL[store.kind] || "Shop"} · {store.hoursLabel || (store.open ? "Open" : "Closed")}
                    </small>
                  </span>
                </button>
              ))}
            </>
          )}

          {itemHits.length > 0 && (
            <>
              <h3>Items</h3>
              {itemHits.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  className="home-search-row"
                  onClick={() =>
                    onPickItem({
                      itemId: item.id,
                      name: item.name,
                      size: item.size,
                      unitPrice: item.estimated_price,
                      quantity: 1,
                      shop: 0,
                      ...(isAdultCategory(item.category) ? { adult: true } : {}),
                    })
                  }
                >
                  <span className="home-search-item-icon" aria-hidden="true">🛒</span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {[item.size, `~${formatNaira(item.estimated_price)}`].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
