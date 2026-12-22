import { useEffect, useState } from "react";
import { MapPin, RotateCcw, Send, Trash2 } from "lucide-react";
import HokadaLoader from "./HokadaLoader";
import { customerApiRequest } from "../lib/customerApi";
import { forgetAddress, setDeliverTo } from "../lib/savedAddresses";

function usedText(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return "Used today";
  if (days === 1) return "Used yesterday";
  if (days < 30) return `Used ${days} days ago`;
  return `Used ${new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}`;
}

// Every address the customer has sent things to, with "Order again" (the last
// order there, at today's prices) and "Deliver here" (start fresh with it).
export default function MyAddresses({ onOrderAgain, onDeliverHere, repeating }) {
  const [addresses, setAddresses] = useState(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(null);

  async function remove(place) {
    if (!window.confirm(`Remove this address from your list?\n\n${place.address}`)) return;
    setRemoving(place.address);
    setError("");
    try {
      await customerApiRequest("/api/my-addresses", { method: "DELETE", body: JSON.stringify({ address: place.address }) });
      forgetAddress(place.address);
      setAddresses((previous) => previous.filter((entry) => entry.address !== place.address));
    } catch (removeError) {
      setError(removeError.message);
    } finally {
      setRemoving(null);
    }
  }

  useEffect(() => {
    let active = true;
    customerApiRequest("/api/my-addresses")
      .then((data) => active && setAddresses(data.addresses || []))
      .catch((loadError) => active && setError(loadError.message));
    return () => {
      active = false;
    };
  }, []);

  if (error && !addresses) return <p className="live-price-hint live-price-error">{error}</p>;
  if (!addresses) return <HokadaLoader compact message="Loading your addresses…" />;
  if (!addresses.length) {
    return <p className="my-addresses-empty">Addresses you deliver to will show here after your first order.</p>;
  }

  return (
    <>
    {error && <p className="live-price-hint live-price-error">{error}</p>}
    <ul className="my-addresses">
      {addresses.map((place) => (
        <li key={place.lastOrderId}>
          <span className="my-addresses-pin" aria-hidden="true">
            <MapPin size={18} />
          </span>
          <div className="my-addresses-text">
            <strong>{place.address}</strong>
            <small>
              {usedText(place.lastUsed)} · {place.orders} {place.orders === 1 ? "order" : "orders"}
              {place.recipientName ? ` · for ${place.recipientName}` : ""}
            </small>
            <div className="my-addresses-actions">
              <button
                type="button"
                className="my-addresses-again"
                disabled={repeating}
                onClick={() => onOrderAgain(place.lastOrderId)}
              >
                <RotateCcw size={15} /> {place.lastKind === "errand" ? "Order again" : "Send again"}
              </button>
              {place.coords && (
                <button
                  type="button"
                  className="my-addresses-here"
                  onClick={() => {
                    setDeliverTo({ address: place.address, coords: place.coords });
                    onDeliverHere();
                  }}
                >
                  <Send size={15} /> Deliver here
                </button>
              )}
              <button
                type="button"
                className="my-addresses-delete"
                disabled={removing === place.address}
                onClick={() => remove(place)}
                aria-label={`Remove ${place.address}`}
              >
                <Trash2 size={15} /> {removing === place.address ? "Removing…" : "Remove"}
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}
