import { useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import GoogleAddressInput from "./GoogleAddressInput";
import { setDeliverTo, useSavedAddresses } from "../lib/savedAddresses";

// Home page: "📍 Deliver to …". Pick it once and shopping starts with it.
export default function DeliverTo() {
  const { current } = useSavedAddresses();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  return (
    <div className={`deliver-to ${open ? "open" : ""}`}>
      <button
        type="button"
        className="deliver-to-chip"
        onClick={() => {
          setTyped("");
          setOpen((value) => !value);
        }}
        aria-expanded={open}
      >
        <span className="deliver-to-icon">
          <MapPin size={18} />
        </span>
        <span className="deliver-to-text">
          <small>Deliver to</small>
          <strong>{current ? current.address : "Set your address"}</strong>
        </span>
        <ChevronDown size={18} className="deliver-to-caret" />
      </button>

      {open && (
        <div className="deliver-to-panel">
          <GoogleAddressInput
            id="deliver-to-address"
            value={typed}
            placeholder="Type a new address"
            confirmed={false}
            onChange={setTyped}
            onSelect={(entry) => {
              setDeliverTo(entry);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
