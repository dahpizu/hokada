function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

// The structured shopping list of an errand, for customers and riders.
export default function ErrandItemList({ items }) {
  return (
    <ul className="errand-items">
      {items.map((line, index) => (
        <li key={`${line.itemId || line.name}-${index}`}>
          <span className="errand-items-qty">{line.quantity}×</span>
          <span className="errand-items-name">
            {line.name}
            {line.size ? <small> {line.size}</small> : null}
            {line.custom ? <small> · customer’s estimate</small> : null}
          </span>
          <span className="errand-items-price">
            ~{formatNaira(Number(line.unitPrice) * Number(line.quantity))}
          </span>
        </li>
      ))}
    </ul>
  );
}
