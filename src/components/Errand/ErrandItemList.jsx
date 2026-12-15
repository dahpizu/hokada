function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

const STATUS_BADGES = {
  found: { icon: "✓", label: "Found", tone: "found" },
  not_found: { icon: "✕", label: "Not available", tone: "missing" },
  replaced: { icon: "⇄", label: "Replaced", tone: "replaced" },
};

// The structured shopping list of an errand, for customers and riders.
// With onChoose, the customer can answer for items the rider couldn't find.
export default function ErrandItemList({ items, onChoose, choosing, canChoose = false }) {
  return (
    <ul className="errand-items">
      {items.map((line, index) => {
        const badge = STATUS_BADGES[line.shopStatus];
        const missing = line.shopStatus === "not_found";
        return (
          <li key={`${line.itemId || line.name}-${index}`} className={badge ? `is-${badge.tone}` : ""}>
            <div className="errand-items-row">
              <span className="errand-items-qty">{line.quantity}×</span>
              <span className="errand-items-name">
                {line.name}
                {line.size ? <small> {line.size}</small> : null}
                {line.custom ? <small> · customer’s estimate</small> : null}
              </span>
              <span className="errand-items-price">
                ~{formatNaira(Number(line.unitPrice) * Number(line.quantity))}
              </span>
            </div>

            {badge && (
              <div className="errand-item-status">
                <span className={`errand-item-badge ${badge.tone}`}>
                  {badge.icon} {badge.label}
                </span>
                {line.shopStatus === "replaced" && line.replacement && (
                  <span className="errand-item-note">Got: {line.replacement}</span>
                )}
                {missing && line.customerChoice && (
                  <span className="errand-item-note">
                    {line.customerChoice === "similar" ? "Customer: get a similar one" : "Customer: skip it"}
                  </span>
                )}
              </div>
            )}

            {missing && canChoose && onChoose && (
              <div className="errand-item-choice">
                <span>{line.customerChoice ? "Change your answer:" : "What should the rider do?"}</span>
                <button
                  type="button"
                  className={line.customerChoice === "similar" ? "chosen" : ""}
                  disabled={choosing === index}
                  onClick={() => onChoose(index, "similar")}
                >
                  👍 Get a similar one
                </button>
                <button
                  type="button"
                  className={line.customerChoice === "skip" ? "chosen" : ""}
                  disabled={choosing === index}
                  onClick={() => onChoose(index, "skip")}
                >
                  🚫 Skip it
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
