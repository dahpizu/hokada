import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bike, ChevronRight, Package, ShoppingBasket, ShoppingCart, Trash2 } from "lucide-react";
import { loadCarts, onCartsChanged, removeCart } from "../../lib/savedCarts";
import { isErrand } from "../../../shared/deliveryState.js";
import {
  describeOrder,
  formatNaira,
  orderDayLabel,
  orderTime,
  orderTotal,
  storeName,
} from "./orderStatus";

const TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
  { id: "carts", label: "In my carts" },
];

const EMPTY_TEXT = {
  all: "You haven’t placed any orders yet.",
  active: "No orders in progress right now.",
  completed: "Completed orders will show here.",
  cancelled: "No cancelled orders.",
  carts: "Shopping you start but don’t order yet is kept here, so you can finish it later.",
};

export default function OrdersPage({ deliveries, onBack, onNewOrder, onSelectDelivery, ownerId = null, onOpenCart }) {
  const [carts, setCarts] = useState(() => loadCarts(ownerId));
  useEffect(() => {
    setCarts(loadCarts(ownerId));
    return onCartsChanged(() => setCarts(loadCarts(ownerId)));
  }, [ownerId]);
  const described = useMemo(
    () =>
      [...deliveries]
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .map((order) => ({ order, info: describeOrder(order) })),
    [deliveries]
  );

  const counts = useMemo(() => {
    const result = { all: described.length, active: 0, completed: 0, cancelled: 0, carts: carts.length };
    for (const { info } of described) result[info.group] += 1;
    return result;
  }, [described, carts.length]);

  const [tab, setTab] = useState(() => (counts.active > 0 ? "active" : "all"));

  const groups = useMemo(() => {
    if (tab === "carts") return [];
    const visible = described.filter(({ info }) => tab === "all" || info.group === tab);
    const byDay = new Map();
    for (const entry of visible) {
      const label = orderDayLabel(entry.order.createdAt);
      if (!byDay.has(label)) byDay.set(label, []);
      byDay.get(label).push(entry);
    }
    return [...byDay.entries()];
  }, [described, tab]);

  return (
    <div className="page orders-page">
      <div className="page-header">
        <button className="back-button" onClick={onBack} aria-label="Go back">
          <ArrowLeft size={19} />
        </button>
        <div>
          <h1>My orders</h1>
          <p>Deliveries and shopping, all in one place.</p>
        </div>
      </div>

      {(deliveries.length > 0 || carts.length > 0) && (
        <div className="orders-tabs" role="tablist" aria-label="Filter orders">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              className={tab === entry.id ? "active" : ""}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
              {counts[entry.id] > 0 && <span>{counts[entry.id]}</span>}
            </button>
          ))}
        </div>
      )}

      {tab === "carts" ? (
        carts.length === 0 ? (
          <div className="orders-empty">
            <span className="orders-empty-icon">
              <ShoppingCart size={30} />
            </span>
            <h3>No unfinished carts</h3>
            <p>{EMPTY_TEXT.carts}</p>
          </div>
        ) : (
          <section className="orders-day">
            <h2>Not ordered yet</h2>
            <div className="orders-list">
              {carts.map((cart) => (
                <CartCard
                  key={cart.id}
                  cart={cart}
                  onOpen={() => onOpenCart?.(cart)}
                  onDelete={() => {
                    if (window.confirm("Delete this cart? Its list will be gone.")) removeCart(ownerId, cart.id);
                  }}
                />
              ))}
            </div>
          </section>
        )
      ) : groups.length === 0 ? (
        <div className="orders-empty">
          <span className="orders-empty-icon">
            <Package size={30} />
          </span>
          <h3>{deliveries.length === 0 ? "No orders yet" : "Nothing here"}</h3>
          <p>{EMPTY_TEXT[tab]}</p>
          {deliveries.length === 0 && (
            <button className="primary-button" onClick={onNewOrder}>
              Place an order
              <Bike size={18} />
            </button>
          )}
        </div>
      ) : (
        groups.map(([day, entries]) => (
          <section key={day} className="orders-day">
            <h2>{day}</h2>
            <div className="orders-list">
              {entries.map(({ order, info }) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  info={info}
                  onOpen={() => onSelectDelivery(order)}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function CartCard({ cart, onOpen, onDelete }) {
  const count = Number(cart.itemCount || 0);
  return (
    <div className="order-card cart-card">
      <button type="button" className="cart-card-open" onClick={onOpen}>
        <div className="order-card-top">
          <span className="order-kind errand">
            <ShoppingCart size={16} />
            Cart
          </span>
          <span className="order-status tone-amber">Not ordered</span>
        </div>
        <strong className="cart-card-shops">{cart.shops || "Shopping list"}</strong>
        <div className="order-card-bottom">
          <span className="order-meta">
            {count} item{count === 1 ? "" : "s"} · {orderDayLabel(cart.updatedAt)}, {orderTime(cart.updatedAt)}
          </span>
          <strong>~{formatNaira(cart.itemsTotal)}</strong>
          <ChevronRight size={18} aria-hidden="true" />
        </div>
        <span className="order-action-hint">Tap to continue and order</span>
      </button>
      <button type="button" className="cart-card-delete" onClick={onDelete} aria-label="Delete this cart">
        <Trash2 size={16} />
        Delete
      </button>
    </div>
  );
}

function OrderCard({ order, info, onOpen }) {
  const errand = isErrand(order);

  return (
    <button type="button" className={`order-card ${info.needsAction ? "needs-action" : ""}`} onClick={onOpen}>
      <div className="order-card-top">
        <span className={`order-kind ${errand ? "errand" : "parcel"}`}>
          {errand ? <ShoppingBasket size={16} /> : <Package size={16} />}
          {errand ? "Shopping" : "Delivery"}
        </span>
        <span className={`order-status tone-${info.tone}`}>{info.label}</span>
      </div>

      <div className="order-route">
        <div>
          <span className="order-dot pickup" aria-hidden="true" />
          <p>
            <small>{errand ? "Store" : "From"}</small>
            {errand ? storeName(order) : order.pickup}
          </p>
        </div>
        <div>
          <span className="order-dot dropoff" aria-hidden="true" />
          <p>
            <small>To</small>
            {order.dropoff}
          </p>
        </div>
      </div>

      <div className="order-card-bottom">
        <span className="order-meta">
          {orderTime(order.createdAt)}
          {order.riderName ? ` · ${order.riderName}` : ""}
        </span>
        <strong>{formatNaira(orderTotal(order))}</strong>
        <ChevronRight size={18} aria-hidden="true" />
      </div>

      {info.needsAction && <span className="order-action-hint">{info.detail}</span>}
    </button>
  );
}
