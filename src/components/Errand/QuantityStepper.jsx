import { Minus, Plus, Trash2 } from "lucide-react";
import { MAX_ITEM_QUANTITY } from "../../../shared/pricing.js";

// – / + control; at 1 the minus becomes a bin that removes the item.
export default function QuantityStepper({ quantity, label, onChange }) {
  return (
    <div className="grocery-stepper">
      <button
        type="button"
        onClick={() => onChange(quantity - 1)}
        aria-label={quantity === 1 ? `Remove ${label}` : `One less ${label}`}
      >
        {quantity === 1 ? <Trash2 size={15} /> : <Minus size={15} />}
      </button>
      <span aria-live="polite">{quantity}</span>
      <button
        type="button"
        onClick={() => onChange(quantity + 1)}
        disabled={quantity >= MAX_ITEM_QUANTITY}
        aria-label={`One more ${label}`}
      >
        <Plus size={15} />
      </button>
    </div>
  );
}
