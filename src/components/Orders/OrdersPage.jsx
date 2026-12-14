import { useMemo, useState } from "react";
import { ArrowLeft, Bike, ChevronRight, Package, ShoppingBasket } from "lucide-react";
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
];

const EMPTY_TEXT = {
  all: "You haven’t placed any orders yet.",
  active: "No orders in progress right now.",
  completed: "Completed orders will show here.",
  cancelled: "No cancelled orders.",
};

export default function OrdersPage({ deliveries, onBack, onNewOrder, onSelectDelivery }) {
  const described = useMemo(
    () =>
      [...deliveries]
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .map((order) => ({ order, info: describeOrder(order) })),
    [deliveries]
  );

  const counts = useMemo(() => {
    const result = { all: described.length, active: 0, completed: 0, cancelled: 0 };
    for (const { info } of described) result[info.group] += 1;
    return result;
  }, [described]);

  const [tab, setTab] = useState(() => (counts.active > 0 ? "active" : "all"));

  const groups = useMemo(() => {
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

      {deliveries.length > 0 && (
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

      {groups.length === 0 ? (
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
