import { History } from "lucide-react";

// "Your addresses" that match what's typed; tap one to use it.
export default function AddressMatches({ matches, onPick, className = "" }) {
  if (!matches.length) return null;
  return (
    <div className={`address-matches ${className}`} role="listbox" aria-label="Your addresses">
      <div className="address-suggest-label">Your addresses</div>
      {matches.map((address) => (
        <button
          key={address}
          type="button"
          role="option"
          aria-selected={false}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(address)}
        >
          <History size={17} aria-hidden="true" />
          <span>{address}</span>
        </button>
      ))}
    </div>
  );
}
