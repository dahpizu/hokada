import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, MapPin } from "lucide-react";
import { answerPrimer, onPrimer } from "../lib/permissionPrimer";

const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");

function wording(kind, rider) {
  if (kind === "camera") {
    return {
      Icon: Camera,
      title: "Allow your camera",
      body: "HOKADA needs your camera to take your photo, your ID and your vehicle for the rider check.",
      alt: "Choose from gallery instead",
    };
  }
  if (rider) {
    return {
      Icon: MapPin,
      title: "Allow your location",
      body: "HOKADA uses your location to send you jobs near you first, and so the customer can follow you on the map during a delivery.",
      androidTip: true,
      alt: null,
    };
  }
  return {
    Icon: MapPin,
    title: "Allow your location",
    body: "HOKADA uses your location to fill in your pickup address, so the rider comes to the right place.",
    alt: "Type my address instead",
  };
}

// Shows the explanation askFirst() asks for. Mounted once per app.
export default function PermissionPrimer({ rider = false }) {
  const [kind, setKind] = useState(null);
  useEffect(() => onPrimer(setKind), []);
  if (!kind) return null;
  const { Icon, title, body, androidTip, alt } = wording(kind, rider);
  const answer = (value) => answerPrimer(kind, value);
  return createPortal(
    <div className="permission-primer" role="dialog" aria-modal="true" aria-labelledby="permission-primer-title">
      <div className="permission-primer-card">
        <span className="permission-primer-icon">
          <Icon size={28} />
        </span>
        <h2 id="permission-primer-title">{title}</h2>
        <p>{body}</p>
        <p className="permission-primer-next">
          On the next screen, tap <strong>Allow</strong>.
          {androidTip && IS_ANDROID && (
            <>
              {" "}
              (Choose <strong>“While using the app”</strong>.)
            </>
          )}
        </p>
        <button type="button" className="permission-primer-go" onClick={() => answer("go")}>
          Continue
        </button>
        {alt ? (
          <button type="button" className="permission-primer-alt" onClick={() => answer("alt")}>
            {alt}
          </button>
        ) : (
          <button type="button" className="permission-primer-alt" onClick={() => answer("cancel")}>
            Not now
          </button>
        )}
      </div>
    </div>,
    document.body
  );
}
